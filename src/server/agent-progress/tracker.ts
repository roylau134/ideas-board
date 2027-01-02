import { getAgentProgressSummary } from '../../shared/progress/progress.js';
import type { AgentProgress, AgentTaskMode } from '../../shared/types.js';
import {
  extractAllGithubPrUrls,
  extractExplicitPrUrl,
  parseGithubPrUrl,
} from '../pr-sync/parsers/parsers.js';

import { formatClock, parseProgressLine } from './parser.js';

const MAX_LOG_LENGTH = 8000;
const TRUNCATED_LOG_TAIL = 7500;
const MAX_RAW_OUTPUT_ANALYSIS_CHARS = 16_384;
const MAX_PARSED_OUTPUT_ANALYSIS_CHARS = 32_768;
const MAX_RECENT_STEPS = 10;
const PR_SCAN_OVERLAP_CHARS = 512;
const HEADLESS_PERMISSION_DENIED_RE =
  /no output produced\s*[—-]\s*a tool required the\s+["']?[^"'\n]+["']?\s+permission/i;

export interface AgentProgressTrackerOptions {
  pid?: number;
  runId?: string;
  mode: AgentTaskMode;
  command: string;
  streamFormat: 'stream-json' | 'text';
  initialPrompt?: string;
  initialLog: string;
  initialActivity?: string;
  ignoredPrUrls?: Iterable<string>;
  expectedGithubRepo?: string | null;
  now?: Date;
}

export class AgentProgressTracker {
  private progress: AgentProgress;
  private baseLog: string;
  private statusFooter = '';
  private stdoutBuf = '';
  private stderrBuf = '';
  private lastDeltaEndedWithoutNewline = false;
  private scanTail = '';
  private permissionScanTail = '';
  private rawOutputTail = '';
  private parsedOutputTail = '';
  private finalResultText = '';
  private detectedExplicitPrUrl?: string;
  private detectedAnyPrUrl?: string;
  private ignoredPrUrls: Set<string>;
  private expectedGithubRepo?: string;
  private headlessPermissionDenied = false;

  constructor(options: AgentProgressTrackerOptions) {
    const startIso = (options.now ?? new Date()).toISOString();
    const initialActivity =
      options.initialActivity ?? 'Starting agent process...';
    this.ignoredPrUrls = new Set(
      Array.from(options.ignoredPrUrls ?? [], (url) =>
        url.trim().toLowerCase(),
      ).filter(Boolean),
    );
    const normalizedExpectedRepo = options.expectedGithubRepo
      ?.trim()
      .toLowerCase();
    this.expectedGithubRepo = normalizedExpectedRepo || undefined;
    this.progress = {
      pid: options.pid,
      runId: options.runId,
      mode: options.mode,
      command: options.command,
      streamFormat: options.streamFormat,
      ...(options.initialPrompt
        ? { initialPrompt: options.initialPrompt }
        : {}),
      startedAt: startIso,
      lastActivityAt: startIso,
      lastHeartbeatAt: startIso,
      phase: 'starting',
      currentActivity: initialActivity,
      eventCount: 0,
      outputBytes: 0,
      recentSteps: [
        `[${formatClock(options.now ?? new Date())}] [Server] 🚀 ${initialActivity}`,
      ],
    };
    this.baseLog = options.initialLog;
  }

  setPid(pid: number | undefined): void {
    this.progress.pid = pid;
  }

  markReattached(now: Date = new Date()): void {
    const iso = now.toISOString();
    this.progress.reattachedAt = iso;
    this.progress.lastHeartbeatAt = iso;
    this.pushStep(
      `[${formatClock(now)}] [Server] 🔄 Reattached after server reload`,
    );
  }

  private matchesExpectedRepo(url: string): boolean {
    if (!this.expectedGithubRepo) return true;
    const parsed = parseGithubPrUrl(url);
    if (!parsed) return false;
    return (
      `${parsed.owner}/${parsed.repo}`.toLowerCase() === this.expectedGithubRepo
    );
  }

  private scanPermissionDenial(text: string): void {
    if (!text) return;
    const scanWindow = this.permissionScanTail + text;
    if (
      !this.headlessPermissionDenied &&
      HEADLESS_PERMISSION_DENIED_RE.test(scanWindow)
    ) {
      this.headlessPermissionDenied = true;
    }
    this.permissionScanTail = scanWindow.slice(-PR_SCAN_OVERLAP_CHARS);
  }

  private scanPrUrls(text: string): void {
    if (!text) return;
    const scanWindow = this.scanTail + text;
    const explicit = extractExplicitPrUrl(scanWindow);
    if (explicit && this.matchesExpectedRepo(explicit)) {
      this.detectedExplicitPrUrl = explicit;
      this.detectedAnyPrUrl = explicit;
    } else {
      const bareUrls = extractAllGithubPrUrls(scanWindow);
      const matchedBareUrl = [...bareUrls]
        .reverse()
        .find(
          (candidate) =>
            !this.ignoredPrUrls.has(candidate.toLowerCase()) &&
            this.matchesExpectedRepo(candidate),
        );
      if (matchedBareUrl) {
        this.detectedAnyPrUrl = matchedBareUrl;
      }
    }
    this.scanTail = scanWindow.slice(-PR_SCAN_OVERLAP_CHARS);
  }

  private scanTextForSignals(text: string): void {
    this.scanPermissionDenial(text);
    this.scanPrUrls(text);
  }

  getDetectedExplicitPrUrl(): string | undefined {
    return this.detectedExplicitPrUrl;
  }

  getDetectedPrUrl(): string | undefined {
    return this.detectedExplicitPrUrl ?? this.detectedAnyPrUrl;
  }

  hasHeadlessPermissionDenial(): boolean {
    return this.headlessPermissionDenied;
  }

  getRawOutputTail(): string {
    return this.rawOutputTail;
  }

  getParsedOutputTail(): string {
    return this.parsedOutputTail;
  }

  getFinalResultText(): string {
    return this.finalResultText;
  }

  private appendParsedOutput(text: string): void {
    if (!text) return;
    this.parsedOutputTail += text;
    if (this.parsedOutputTail.length > MAX_PARSED_OUTPUT_ANALYSIS_CHARS) {
      this.parsedOutputTail = this.parsedOutputTail.slice(
        -MAX_PARSED_OUTPUT_ANALYSIS_CHARS,
      );
    }
  }

  private appendBaseLog(text: string): void {
    if (!text) return;
    this.baseLog += text;
    if (this.baseLog.length > MAX_LOG_LENGTH) {
      this.baseLog =
        '...(truncated)\n' + this.baseLog.slice(-TRUNCATED_LOG_TAIL);
    }
  }

  private pushStep(step: string): void {
    if (!step) return;
    const prev =
      this.progress.recentSteps[this.progress.recentSteps.length - 1];
    if (prev === step) return;
    this.progress.recentSteps.push(step);
    if (this.progress.recentSteps.length > MAX_RECENT_STEPS) {
      this.progress.recentSteps.splice(
        0,
        this.progress.recentSteps.length - MAX_RECENT_STEPS,
      );
    }
  }

  private handleLine(
    line: string,
    source: 'stdout' | 'stderr',
    now: Date,
  ): boolean {
    const event = parseProgressLine(line, source, now);
    if (!event) return false;

    this.progress.eventCount += 1;
    if (event.phase) {
      this.progress.phase = event.phase;
    }
    if (event.activity) {
      this.progress.currentActivity = event.activity;
    }
    if (event.step) {
      this.pushStep(event.step);
    }
    if (event.resultText) {
      this.finalResultText = event.resultText;
      this.scanTextForSignals(event.resultText);
    }
    if (event.logText) {
      this.scanTextForSignals(event.logText);
      if (this.lastDeltaEndedWithoutNewline && !event.isDelta) {
        this.appendBaseLog('\n');
        this.appendParsedOutput('\n');
        this.lastDeltaEndedWithoutNewline = false;
      }
      this.appendBaseLog(event.logText);
      this.appendParsedOutput(event.logText);
      if (event.isDelta) {
        this.lastDeltaEndedWithoutNewline = !event.logText.endsWith('\n');
      } else {
        this.lastDeltaEndedWithoutNewline = false;
      }
    }
    return true;
  }

  onChunk(
    source: 'stdout' | 'stderr',
    chunk: Buffer | string,
    now: Date = new Date(),
  ): { updated: boolean } {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (buf.length === 0) return { updated: false };

    const iso = now.toISOString();
    this.progress.outputBytes += buf.length;
    this.progress.lastActivityAt = iso;
    this.progress.lastHeartbeatAt = iso;
    this.statusFooter = '';

    const text = buf.toString('utf8');
    this.rawOutputTail += text;
    if (this.rawOutputTail.length > MAX_RAW_OUTPUT_ANALYSIS_CHARS) {
      this.rawOutputTail = this.rawOutputTail.slice(
        -MAX_RAW_OUTPUT_ANALYSIS_CHARS,
      );
    }
    this.scanPermissionDenial(text);
    if (this.progress.streamFormat !== 'stream-json') {
      this.scanPrUrls(text);
    }
    const combined =
      (source === 'stdout' ? this.stdoutBuf : this.stderrBuf) + text;
    const lines = combined.split('\n');
    const remainder = lines.pop() ?? '';

    if (source === 'stdout') {
      this.stdoutBuf = remainder;
    } else {
      this.stderrBuf = remainder;
    }

    lines.forEach((line) => {
      this.handleLine(line, source, now);
    });

    return { updated: true };
  }

  flush(now: Date = new Date()): void {
    if (this.stdoutBuf) {
      const remaining = this.stdoutBuf;
      this.stdoutBuf = '';
      this.handleLine(remaining, 'stdout', now);
    }
    if (this.stderrBuf) {
      const remaining = this.stderrBuf;
      this.stderrBuf = '';
      this.handleLine(remaining, 'stderr', now);
    }
    if (this.lastDeltaEndedWithoutNewline) {
      this.appendBaseLog('\n');
      this.lastDeltaEndedWithoutNewline = false;
    }
  }

  onHeartbeat(now: Date = new Date()): void {
    this.progress.lastHeartbeatAt = now.toISOString();
    const summary = getAgentProgressSummary(
      this.progress,
      'running',
      now.getTime(),
    );
    const ts = formatClock(now);
    const pidPart = this.progress.pid ? `, PID ${this.progress.pid}` : '';

    if (summary.health === 'possibly_stuck') {
      this.statusFooter = `\n[Server] ⚠️ [${ts}] Still running — no output for ${summary.idleLabel} (elapsed ${summary.elapsedLabel}${pidPart}) — may be stuck`;
    } else if (summary.health === 'quiet' || summary.idleMs >= 5000) {
      this.statusFooter = `\n[Server] ⏳ [${ts}] Still running (elapsed ${summary.elapsedLabel}, last output ${summary.idleLabel} ago${pidPart})`;
    } else {
      this.statusFooter = `\n[Server] ⏳ [${ts}] Active (elapsed ${summary.elapsedLabel}, ${this.progress.eventCount} events${pidPart})`;
    }
  }

  finalize(
    outcome: 'completed' | 'stopped' | 'out_of_credit' | 'error',
    summaryText: string,
    now: Date = new Date(),
  ): void {
    this.flush(now);
    this.statusFooter = '';
    const iso = now.toISOString();
    this.progress.phase = outcome;
    this.progress.currentActivity = summaryText;
    this.progress.lastHeartbeatAt = iso;
    this.progress.finishedAt = iso;
    const icon =
      outcome === 'completed'
        ? '✅'
        : outcome === 'stopped'
          ? '🛑'
          : outcome === 'out_of_credit'
            ? '⏸️'
            : '❌';
    this.pushStep(`[${formatClock(now)}] [Server] ${icon} ${summaryText}`);
  }

  getCommentText(): string {
    return this.baseLog + this.statusFooter;
  }

  getSnapshot(): AgentProgress {
    return {
      ...this.progress,
      recentSteps: [...this.progress.recentSteps],
    };
  }
}
