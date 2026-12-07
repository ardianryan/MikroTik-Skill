import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import type { Command } from 'commander';
import chalk from 'chalk';
import type { CliContext } from '../common.js';
import { ConnectionManager } from '../../client/connection-manager.js';
import { McpInstaller } from '../../mcp/installer.js';
import { formatBatchDiff, type DiffEntry } from '../../safety/diff.js';
import { NocDoctor } from '../../safety/noc-doctor.js';
import { listRollbackEntries, markRollbackExecuted, recordRollbackEntry } from '../../safety/rollback-journal.js';
import { ConfigSanitizer } from '../../safety/sanitizer.js';

export function registerNocCommands(program: Command, ctx: CliContext): void {
  program
    .command('doctor')
    .description('Run NOC failure, crash dump, thermal, link-flap, and log forensic audit.')
    .option('-f, --format <type>', 'Output format: text | markdown | json', 'text')
    .option('-o, --output <file>', 'Save diagnostic report to a file')
    .option('--fix <id>', 'Preview or apply auto-fix for a NOC finding (e.g. NOC-01)')
    .option('--dry-run', 'Preview auto-fix without executing', false)
    .action(async (opts: { format?: string; output?: string; fix?: string; dryRun?: boolean }) => {
      const config = ctx.activeConfig();
      const conn = new ConnectionManager(config);
      try {
        const report = await NocDoctor.diagnose(conn);

        if (opts.fix) {
          const finding = report.findings.find((f) => f.id.toLowerCase() === opts.fix!.toLowerCase());
          if (!finding) {
            console.error(chalk.red(`Finding '${opts.fix}' not found in NOC Doctor report.`));
            process.exitCode = 1;
            return;
          }
          if (!finding.autoFix) {
            console.log(chalk.yellow(`[${finding.id}] "${finding.title}" requires manual remediation:\n  ${finding.recommendation}`));
            return;
          }
          const diff: DiffEntry[] = [
            {
              type: 'MODIFY',
              target: `/noc-doctor/${finding.id}`,
              details: { command: finding.autoFix.command, rollback: finding.autoFix.rollback },
              previous: { severity: finding.severity, impact: finding.plainImpact },
            },
          ];
          console.log(formatBatchDiff(diff));
          const globalOpts = ctx.getCommandOptions();
          if (opts.dryRun || globalOpts.apply !== true) {
            console.log(chalk.yellow('Dry-run preview complete. Pass global `--apply` in an interactive TTY to execute under 30s Watchdog.'));
            return;
          }
          if (!process.stdin.isTTY || !process.stdout.isTTY) {
            console.error(chalk.red('Interactive TTY required to confirm NOC auto-fix.'));
            process.exitCode = 1;
            return;
          }
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          const answer = (await rl.question(chalk.yellow.bold('Apply this fix under 30s Safe-Mode Watchdog? Type APPLY: '))).trim();
          rl.close();
          if (answer !== 'APPLY') {
            console.log(chalk.gray('Aborted by user.'));
            return;
          }
          const guardedConn = new ConnectionManager(config, {
            dryRun: false,
            reason: `CLI NOC Doctor fix ${finding.id}: ${finding.autoFix.title}`,
            rollback: finding.autoFix.rollback,
            confirm: async () => true,
          });
          try {
            await guardedConn.executeScript(finding.autoFix.command);
            const rb = recordRollbackEntry({
              routerName: config.host,
              host: config.host,
              actionTitle: finding.autoFix.title,
              command: finding.autoFix.command,
              rollback: finding.autoFix.rollback,
            });
            console.log(chalk.green(`✔ Applied ${finding.id} successfully! Rollback point saved: ${rb.id}`));
          } finally {
            await guardedConn.close();
          }
          return;
        }

        if (opts.format === 'json') {
          const jsonText = JSON.stringify(report, null, 2);
          if (opts.output) fs.writeFileSync(opts.output, jsonText, 'utf8');
          else console.log(jsonText);
          return;
        }

        if (opts.format === 'markdown') {
          const md = NocDoctor.formatMarkdownReport(report);
          if (opts.output) fs.writeFileSync(opts.output, md, 'utf8');
          else console.log(md);
          return;
        }

        const badge =
          report.overallHealth === 'CRITICAL'
            ? chalk.bgRed.white.bold(' CRITICAL ')
            : report.overallHealth === 'DEGRADED'
            ? chalk.bgYellow.black.bold(' DEGRADED ')
            : chalk.bgGreen.black.bold(' HEALTHY ');

        console.log(chalk.cyan.bold(`\n=== MikroTik NOC Doctor [${report.summary.boardModel} | ${report.summary.version}] ===`));
        console.log(`Health: ${badge}  CPU: ${report.summary.cpuLoad}%  RAM: ${report.summary.memoryUsedPercent}%  Temp: ${report.summary.maxTempC ?? 'N/A'}°C  Links: ${report.summary.activeInterfaces}/${report.summary.totalInterfaces} UP\n`);

        for (const f of report.findings) {
          const sev =
            f.severity === 'CRITICAL'
              ? chalk.red('[CRIT]')
              : f.severity === 'HIGH'
              ? chalk.magenta('[HIGH]')
              : f.severity === 'WARN'
              ? chalk.yellow('[WARN]')
              : f.severity === 'INFO'
              ? chalk.blue('[INFO]')
              : chalk.green('[OK]  ');
          console.log(`${chalk.cyan(`[${f.id}]`)} ${sev} ${chalk.bold(f.title)}`);
          console.log(`        Impact : ${f.plainImpact}`);
          console.log(`        Detail : ${chalk.gray(f.technicalDetail)}`);
          console.log(`        Action : ${chalk.green(f.recommendation)}`);
          if (f.autoFix) {
            console.log(`        Fix    : ${chalk.yellow(`mtik --apply doctor --fix ${f.id}`)}`);
          }
          console.log('');
        }

        if (opts.output) {
          fs.writeFileSync(opts.output, NocDoctor.formatMarkdownReport(report), 'utf8');
          console.log(chalk.green(`Markdown report saved to ${opts.output}`));
        }
      } catch (err) {
        console.error(chalk.red(`NOC Doctor failed: ${ConfigSanitizer.sanitizeText(err instanceof Error ? err.message : String(err))}`));
        process.exitCode = 1;
      } finally {
        await conn.close();
      }
    });

  program
    .command('rollback [id]')
    .description('List or execute saved Quick Rollback recovery points with 30s Safe-Mode Watchdog.')
    .option('-l, --list', 'List recorded rollback points', false)
    .option('--dry-run', 'Preview rollback script without executing', false)
    .action(async (id: string | undefined, opts: { list?: boolean; dryRun?: boolean }) => {
      const config = ctx.activeConfig();
      const entries = listRollbackEntries(config.host);

      if (opts.list || !id) {
        console.log(chalk.cyan.bold(`\n=== Saved Quick Rollback Points [${config.host}] ===\n`));
        if (entries.length === 0) {
          console.log(chalk.gray('No rollback points recorded for this router yet.'));
          return;
        }
        for (const entry of entries) {
          const status = entry.status === 'ROLLED_BACK' ? chalk.gray('[ROLLED_BACK]') : chalk.green('[APPLIED]    ');
          console.log(`  ${chalk.cyan(entry.id)} ${status} ${chalk.bold(entry.actionTitle)} (${entry.timestamp})`);
          console.log(`             Rollback: ${chalk.yellow(entry.rollback)}`);
        }
        console.log(chalk.gray('\nRun `mtik --apply rollback <id>` to revert a change safely.\n'));
        return;
      }

      const target = entries.find((e) => e.id === id);
      if (!target) {
        console.error(chalk.red(`Rollback ID '${id}' not found for ${config.host}.`));
        process.exitCode = 1;
        return;
      }

      console.log(formatBatchDiff([
        { type: 'MODIFY', target: `/rollback/${target.id}`, details: { rollback: target.rollback }, previous: { applied: target.command } },
      ]));

      const globalOpts = ctx.getCommandOptions();
      if (opts.dryRun || globalOpts.apply !== true) {
        console.log(chalk.yellow('Dry-run preview. Pass `--apply` in an interactive TTY to execute rollback.'));
        return;
      }
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(chalk.red('Interactive TTY required to execute rollback.'));
        process.exitCode = 1;
        return;
      }

      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = (await rl.question(chalk.yellow.bold(`Execute rollback ${target.id} under 30s Watchdog? Type APPLY: `))).trim();
      rl.close();
      if (answer !== 'APPLY') {
        console.log(chalk.gray('Rollback cancelled.'));
        return;
      }

      const conn = new ConnectionManager(config, {
        dryRun: false,
        reason: `CLI Quick Rollback ${target.id}: ${target.actionTitle}`,
        rollback: target.command,
        confirm: async () => true,
      });
      try {
        await conn.executeScript(target.rollback);
        markRollbackExecuted(target.id);
        console.log(chalk.green(`✔ Rolled back "${target.actionTitle}" [${target.id}] successfully!`));
      } catch (err) {
        console.error(chalk.red(`Rollback failed: ${ConfigSanitizer.sanitizeText(err instanceof Error ? err.message : String(err))}`));
        process.exitCode = 1;
      } finally {
        await conn.close();
      }
    });

  program
    .command('update')
    .description('Update MikroTik-Skill directly from Git (no npm token or npx required).')
    .action(() => {
      const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
      if (!fs.existsSync(path.join(repoRoot, '.git'))) {
        console.error(chalk.red(`Git repository not found at ${repoRoot}. Clone via Git to enable zero-token updates.`));
        process.exitCode = 1;
        return;
      }
      try {
        console.log(chalk.cyan.bold('Updating MikroTik-Skill from Git remote...'));
        execFileSync('git', ['pull', '--ff-only'], { cwd: repoRoot, stdio: 'inherit' });
        execFileSync('npm', ['ci', '--ignore-scripts'], { cwd: repoRoot, stdio: 'inherit' });
        execFileSync('npm', ['run', 'build'], { cwd: repoRoot, stdio: 'inherit' });
        McpInstaller.syncAntigravitySkill();
        console.log(chalk.green.bold('\n✔ Update complete via Git!'));
      } catch (err) {
        console.error(chalk.red(`Update failed: ${ConfigSanitizer.sanitizeText(err instanceof Error ? err.message : String(err))}`));
        process.exitCode = 1;
      }
    });
}
