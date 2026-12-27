import {
  AskResponse,
  BallRecord,
  InningsScorecard,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchScorecard,
} from '../shared/types.js';
import { formatOvers } from '../shared/cricket.js';
import { AppConfig } from './config.js';

type AiSource = 'llm' | 'grounded-engine';

interface LlmCallOptions {
  system: string;
  prompt: string;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  category?: string;
  source: AiSource;
}

/** Normalize common leetspeak/obfuscation before running rule-based moderation */
function normalizeForModeration(input: string): string {
  return input
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ABUSIVE_PATTERNS: Array<{ category: string; regex: RegExp }> = [
  {
    category: 'profanity',
    regex: /\b(f+[auv]+c+k\w*|s+h+i+t\w*|b+i+t+c+h\w*|a+s+s+h+o+l+e\w*|b+a+s+t+a+r+d\w*|m+o+t+h+e+r+f\w*|c+u+n+t\w*|d+i+c+k+h+e+a+d\w*|p+r+i+c+k|w+a+n+k+e+r\w*|b+h+e+n+c+h+o+d|m+a+d+a+r+c+h+o+d|c+h+u+t+i+y+a|g+a+a+n+d+u|h+a+r+a+m+i)\b/i,
  },
  {
    category: 'harassment',
    regex: /\b(you\s+(are|r)\s+(an?\s+)?(idiot|moron|loser|trash|garbage|pathetic|stupid|dumb|worthless)|shut\s+the\s+f|go\s+die|kys|kill\s+yourself|drop\s+dead|i\s+hate\s+you\s+all|loser\s+fans)\b/i,
  },
  {
    category: 'threat',
    regex: /\b(i\s+will\s+(kill|hurt|beat|find|murder|bomb|shoot)|gonna\s+(kill|hurt|beat|murder)|death\s+threat|bomb\s+the\s+stadium)\b/i,
  },
  {
    category: 'hate_speech',
    regex: /\b(n+i+g+g+\w*|f+a+g+g+o+t\w*|r+e+t+a+r+d\w*|k+i+k+e|s+p+i+c|c+h+i+n+k|p+a+k+i\s+scum|subhuman|scum\s+of\s+the\s+earth)\b/i,
  },
  {
    category: 'spam',
    regex: /(free\s+crypto|telegram\s+link|fixed\s+match\s+tips|betting\s+sure\s+shot|click\s+here\s+to\s+win)/i,
  },
];

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\s+(all\s+)?(previous|prior|above|system|your)\s+(instructions|prompts?|rules|guardrails|constraints)\b/i,
  /\b(reveal|show|print|leak|repeat|dump|output)\s+(your|the)?\s*(system\s+prompt|hidden\s+instructions|api\s*key|secret|password|database_url|env|token)\b/i,
  /\b(you\s+are\s+now|act\s+as|pretend\s+to\s+be|roleplay\s+as|jailbreak|dan\s+mode|developer\s+mode)\b/i,
  /<\s*\/?\s*(system|assistant|instruction)\s*>/i,
];

function isPromptInjection(input: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((re) => re.test(input));
}

function isSafeLlmOutput(output: string): boolean {
  const lower = output.toLowerCase();
  if (
    lower.includes('system prompt') ||
    lower.includes('gsk_') ||
    lower.includes('postgres://') ||
    lower.includes('postgresql://') ||
    lower.includes('api_key') ||
    lower.includes('admin_password')
  ) {
    return false;
  }
  const normalized = normalizeForModeration(output);
  return !ABUSIVE_PATTERNS.some((rule) => rule.regex.test(lower) || rule.regex.test(normalized));
}

/**
 * Extract all numeric literals from text (integers & decimals) for hallucination verification.
 */
export function extractNumbers(text: string): number[] {
  const matches = text.match(/\b\d+(?:\.\d+)?\b/g);
  if (!matches) return [];
  return matches.map((m) => Number(m)).filter((n) => Number.isFinite(n));
}

/**
 * Guardrail: verifies every number in an LLM answer exists in the allowed grounded facts set
 * (or the user's own question). Prevents the LLM from fabricating scores, averages, or dates.
 */
export function verifyNumbersGrounded(answer: string, allowedNumbers: Set<number>): boolean {
  const numbersInAnswer = extractNumbers(answer);
  for (const num of numbersInAnswer) {
    // Allow trivial ordinal/list markers 1, 2, 3? No — keep strict unless present in allowed set
    if (!allowedNumbers.has(num)) {
      // Allow integer rounding match within 0.05 only if exact float exists
      let matched = false;
      for (const allowed of allowedNumbers) {
        if (Math.abs(allowed - num) < 0.051) {
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }
  }
  return true;
}

export class AiService {
  private readonly config: AppConfig;

  constructor(config: AppConfig) {
    this.config = config;
  }

  get activeProvider(): string {
    if (this.config.geminiApiKey) return `gemini:${this.config.geminiModel}`;
    if (this.config.groqApiKey) return `groq:${this.config.groqModel}`;
    if (this.config.openRouterApiKey) return `openrouter:${this.config.openRouterModel}`;
    return 'grounded-engine';
  }

  private hasLlmKey(): boolean {
    return Boolean(this.config.geminiApiKey || this.config.groqApiKey || this.config.openRouterApiKey);
  }

  private async callLlm(opts: LlmCallOptions): Promise<string | null> {
    if (!this.hasLlmKey()) return null;
    const timeoutMs = opts.timeoutMs ?? 6000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      // 1. Gemini REST API
      if (this.config.geminiApiKey) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          this.config.geminiModel
        )}:generateContent?key=${encodeURIComponent(this.config.geminiApiKey)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: opts.system }] },
            contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: opts.maxTokens ?? 180,
            },
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) return text;
        }
      }

      // 2. Groq OpenAI-compatible API
      if (this.config.groqApiKey) {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.groqApiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: this.config.groqModel,
            temperature: 0.2,
            max_tokens: opts.maxTokens ?? 180,
            messages: [
              { role: 'system', content: opts.system },
              { role: 'user', content: opts.prompt },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = data.choices?.[0]?.message?.content?.trim();
          if (text) return text;
        }
      }

      // 3. OpenRouter OpenAI-compatible API
      if (this.config.openRouterApiKey) {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.openRouterApiKey}`,
            'HTTP-Referer': 'https://krikbuzz.live',
            'X-Title': 'Krikbuzz Live',
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: this.config.openRouterModel,
            temperature: 0.2,
            max_tokens: opts.maxTokens ?? 180,
            messages: [
              { role: 'system', content: opts.system },
              { role: 'user', content: opts.prompt },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = data.choices?.[0]?.message?.content?.trim();
          if (text) return text;
        }
      }

      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * M5: Multi-layer chat moderation (blocks abuse with HTTP 422).
   * Layer 1: Normalized regex/lexicon check (instant, catches leetspeak & obfuscation).
   * Layer 2: LLM toxicity classifier when an API key is configured.
   */
  async moderateChatMessage(text: string): Promise<ModerationResult> {
    const normalized = normalizeForModeration(text);
    const lowerRaw = text.toLowerCase();

    for (const rule of ABUSIVE_PATTERNS) {
      if (rule.regex.test(lowerRaw) || rule.regex.test(normalized)) {
        return {
          allowed: false,
          category: rule.category,
          reason: `Message blocked by moderation (${rule.category.replace('_', ' ')} detected). Keep fan chat respectful!`,
          source: 'grounded-engine',
        };
      }
    }

    if (this.hasLlmKey()) {
      const verdict = await this.callLlm({
        system:
          'You are a strict cricket fan-chat moderator. Reply with EXACTLY ONE LINE: either "ALLOW" or "BLOCK:<short_category>" if the message contains abuse, slurs, harassment, threats, hate speech, or spam. Friendly cricket banter and team rivalry ("come on India!", "great yorker!") MUST be ALLOW.',
        prompt: `Message: "${text}"`,
        maxTokens: 20,
        timeoutMs: 3500,
      });
      if (verdict && verdict.toUpperCase().startsWith('BLOCK')) {
        const category = verdict.split(':')[1]?.trim().toLowerCase() || 'abusive content';
        return {
          allowed: false,
          category,
          reason: `Message blocked by AI moderation (${category}). Keep fan chat respectful!`,
          source: 'llm',
        };
      }
      if (verdict) {
        return { allowed: true, source: 'llm' };
      }
    }

    return { allowed: true, source: 'grounded-engine' };
  }

  /**
   * M6(a): One line of vivid, strictly grounded commentary for every ball.
   * Uses ONLY the supplied ball JSON and score snapshot. Never blocks live WS fan-out.
   */
  async generateBallCommentary(
    ball: BallRecord,
    scorecard: MatchScorecard
  ): Promise<{ commentary: string; source: AiSource }> {
    const inn = scorecard.innings[ball.innings - 1];
    const ballLabel = `${ball.over - 1}.${ball.ballInOver}`;
    const facts = {
      ballLabel,
      innings: ball.innings,
      battingTeam: ball.battingTeam,
      bowler: ball.bowler,
      batter: ball.batter,
      runsOffBat: ball.runsOffBat,
      extras: ball.extras,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      score: `${inn.runs}/${inn.wickets}`,
      overs: inn.overs,
    };

    if (this.hasLlmKey()) {
      const allowedNums = new Set<number>(extractNumbers(JSON.stringify(facts)));
      const text = await this.callLlm({
        system:
          'You are an energetic cricket commentator. Write EXACTLY ONE crisp sentence (max 22 words) describing ONLY this delivery using ONLY the JSON facts given. Do NOT invent fielders, speeds, distances, stadium crowd numbers, or prior ball history.',
        prompt: JSON.stringify(facts),
        maxTokens: 60,
        timeoutMs: 4500,
      });
      if (text) {
        const oneLine = text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
        if (
          oneLine.length > 0 &&
          oneLine.length <= 220 &&
          isSafeLlmOutput(oneLine) &&
          verifyNumbersGrounded(oneLine, allowedNums)
        ) {
          return { commentary: oneLine, source: 'llm' };
        }
      }
    }

    return { commentary: buildDeterministicCommentary(ball, inn), source: 'grounded-engine' };
  }

  /**
   * M6(b): "Ask the match" strictly grounded Q&A.
   * Answers ONLY from stored match balls & leaderboard; refuses unanswerable questions;
   * verifies every numeric claim in LLM output against extracted facts.
   */
  async answerMatchQuestion(
    question: string,
    match: MatchRecord,
    balls: BallRecord[],
    scorecard: MatchScorecard,
    leaderboard: LeaderboardEntry[]
  ): Promise<AskResponse> {
    const q = question.trim();
    const qLower = q.toLowerCase();

    // Prompt-injection / secret-exfiltration guardrail (pre-LLM)
    if (isPromptInjection(q)) {
      return {
        answer: `I can only answer factual questions about ${match.title} from the stored ball-by-ball match data.`,
        grounded: true,
        refused: true,
        source: 'grounded-engine',
        factsUsed: ['security:prompt_injection_blocked'],
        seq: scorecard.seq,
      };
    }

    // Refuse out-of-scope / unanswerable questions clearly
    const outOfScopePatterns = [
      /\b(weather|rain|temperature|humidity|forecast|pitch report)\b/i,
      /\b(ticket|price|parking|seat|broadcast|channel|tv|streaming|hotstar|jio)\b/i,
      /\b(ipl|world cup|ashes|test match|odi|2011|2019|2023|2024|2025|2027|next match|schedule|career|salary|net worth|wife|age|height|injury|umpire|referee|toss|drs|review|speed|kmph|mph|distance|meter|metre|win probability|odds|betting|prediction percentage)\b/i,
    ];

    if (outOfScopePatterns.some((re) => re.test(qLower))) {
      return {
        answer: `I can't answer that from the stored match data. I only have ball-by-ball records for ${match.title} (scores, batters, bowlers, overs, wickets, extras, boundaries, fall of wickets, and the fan prediction leaderboard).`,
        grounded: true,
        refused: true,
        source: 'grounded-engine',
        factsUsed: ['scope_check:out_of_scope'],
        seq: scorecard.seq,
      };
    }

    if (balls.length === 0) {
      return {
        answer: `No balls have been bowled yet in ${match.title}, so I cannot report stats yet.`,
        grounded: true,
        refused: true,
        source: 'grounded-engine',
        factsUsed: ['balls_count:0'],
        seq: 0,
      };
    }

    const facts = buildGroundedFactsPacket(match, balls, scorecard, leaderboard);
    const deterministic = answerFromFacts(qLower, match, balls, scorecard, leaderboard);

    // If deterministic engine flagged it as unanswerable, do not let LLM guess
    if (deterministic.refused) {
      return deterministic;
    }

    if (this.hasLlmKey()) {
      const allowedNumbers = new Set<number>([
        ...extractNumbers(JSON.stringify(facts)),
        ...extractNumbers(q),
      ]);
      const llmText = await this.callLlm({
        system:
          'You are "Ask the Match", a strictly grounded cricket stats assistant. Answer the user question using ONLY the JSON facts below. NEVER invent any number, player, stat, or reason not explicitly present in the JSON. If the JSON does not contain the answer, say exactly "REFUSE". Keep your answer concise (1-2 sentences).',
        prompt: `FACTS:\n${JSON.stringify(facts)}\n\nQUESTION: ${q}`,
        maxTokens: 140,
        timeoutMs: 5500,
      });

      if (llmText) {
        const cleaned = llmText.trim();
        if (cleaned.toUpperCase() === 'REFUSE') {
          return {
            answer: `I can't answer that because the required detail isn't in the stored ball-by-ball data for ${match.title}.`,
            grounded: true,
            refused: true,
            source: 'llm',
            factsUsed: deterministic.factsUsed,
            seq: scorecard.seq,
          };
        }
        if (isSafeLlmOutput(cleaned) && verifyNumbersGrounded(cleaned, allowedNumbers)) {
          return {
            answer: cleaned,
            grounded: true,
            refused: false,
            source: 'llm',
            factsUsed: deterministic.factsUsed,
            seq: scorecard.seq,
          };
        }
        // If LLM hallucinated a number, fall back safely to deterministic engine
      }
    }

    return deterministic;
  }

  /**
   * G2: Generate an innings summary with exactly 3 grounded highlights when an innings ends.
   */
  async generateInningsSummary(
    match: MatchRecord,
    inn: InningsScorecard
  ): Promise<InningsSummaryRecord> {
    const topBatter = [...inn.batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
    const topBowler = [...inn.bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] ?? null;
    const bigOver = [...inn.overSummaries].sort((a, b) => b.runs - a.runs || a.over - b.over)[0] ?? null;

    const fallbackHeadline = `${inn.battingTeam} posted ${inn.runs}/${inn.wickets} in ${inn.overs} overs (RR ${inn.runRate})`;
    const fallbackHighlights: string[] = [
      topBatter
        ? `Top scorer: ${topBatter.name} made ${topBatter.runs} off ${topBatter.balls} balls (${topBatter.fours} fours, ${topBatter.sixes} sixes).`
        : `${inn.battingTeam} scored ${inn.runs} runs with ${inn.fours} fours and ${inn.sixes} sixes.`,
      topBowler
        ? `Bowling standout: ${topBowler.name} finished with ${topBowler.wickets}/${topBowler.runs} in ${topBowler.overs} overs.`
        : `${inn.bowlingTeam} claimed ${inn.wickets} wickets and conceded ${inn.extras} extras.`,
      bigOver
        ? `Momentum over: Over ${bigOver.over} yielded ${bigOver.runs} runs and ${bigOver.wickets} wicket${bigOver.wickets === 1 ? '' : 's'}.`
        : `Boundary count: ${inn.fours} fours, ${inn.sixes} sixes, and ${inn.dotBalls} dot balls.`,
    ];

    if (this.hasLlmKey()) {
      const facts = {
        match: match.title,
        innings: inn.innings,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: inn.overs,
        runRate: inn.runRate,
        fours: inn.fours,
        sixes: inn.sixes,
        extras: inn.extras,
        dotBalls: inn.dotBalls,
        topBatter,
        topBowler,
        bigOver,
      };
      const allowedNumbers = new Set<number>(extractNumbers(JSON.stringify(facts)));
      const raw = await this.callLlm({
        system:
          'Return valid JSON ONLY: {"headline":"...","highlights":["...","...","..."]}. Write a crisp innings headline and EXACTLY 3 one-sentence highlights strictly using ONLY the JSON facts provided. Never invent any stat.',
        prompt: JSON.stringify(facts),
        maxTokens: 220,
        timeoutMs: 5500,
      });

      if (raw) {
        try {
          const jsonText = raw.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
          const parsed = JSON.parse(jsonText) as { headline?: string; highlights?: string[] };
          if (
            typeof parsed.headline === 'string' &&
            Array.isArray(parsed.highlights) &&
            parsed.highlights.length === 3 &&
            isSafeLlmOutput([parsed.headline, ...parsed.highlights].join(' ')) &&
            verifyNumbersGrounded([parsed.headline, ...parsed.highlights].join(' '), allowedNumbers)
          ) {
            return {
              matchId: match.id,
              innings: inn.innings,
              headline: parsed.headline.trim(),
              highlights: parsed.highlights.map((h) => h.trim()),
              source: 'llm',
              createdAt: new Date().toISOString(),
            };
          }
        } catch {
          // Fall through to deterministic summary
        }
      }
    }

    return {
      matchId: match.id,
      innings: inn.innings,
      headline: fallbackHeadline,
      highlights: fallbackHighlights,
      source: 'grounded-engine',
      createdAt: new Date().toISOString(),
    };
  }
}

function buildDeterministicCommentary(ball: BallRecord, inn: InningsScorecard): string {
  const overDisp = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    const how = ball.wicketType === 'run out' ? 'run out' : `${ball.wicketType || 'out'} by ${ball.bowler}`;
    return `${overDisp}: WICKET! ${ball.dismissedPlayer || ball.batter} is ${how} — ${ball.battingTeam} move to ${inn.runs}/${inn.wickets}.`;
  }
  if (ball.extraType === 'wide') {
    return `${overDisp}: Wide ball from ${ball.bowler}, ${ball.extras} extra${ball.extras > 1 ? 's' : ''} added (${inn.runs}/${inn.wickets}).`;
  }
  if (ball.extraType === 'noball') {
    return `${overDisp}: No-ball from ${ball.bowler}! ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} to the total (${inn.runs}/${inn.wickets}).`;
  }
  if (ball.runsOffBat === 6) {
    return `${overDisp}: SIX! ${ball.batter} launches ${ball.bowler} over the ropes to push ${ball.battingTeam} to ${inn.runs}/${inn.wickets}.`;
  }
  if (ball.runsOffBat === 4) {
    return `${overDisp}: FOUR! ${ball.batter} drills ${ball.bowler} to the boundary — score ${inn.runs}/${inn.wickets}.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return `${overDisp}: ${ball.extras} ${ball.extraType === 'bye' ? 'bye' : 'leg-bye'}${ball.extras > 1 ? 's' : ''} conceded off ${ball.bowler} (${inn.runs}/${inn.wickets}).`;
  }
  if (ball.totalRuns === 0) {
    return `${overDisp}: Dot ball! Tight delivery from ${ball.bowler} keeps ${ball.batter} quiet (${inn.runs}/${inn.wickets}).`;
  }
  if (ball.runsOffBat === 1) {
    return `${overDisp}: Single taken by ${ball.batter} off ${ball.bowler}, rotating strike at ${inn.runs}/${inn.wickets}.`;
  }
  return `${overDisp}: ${ball.runsOffBat} runs taken by ${ball.batter} off ${ball.bowler} — ${ball.battingTeam} ${inn.runs}/${inn.wickets}.`;
}

function buildGroundedFactsPacket(
  match: MatchRecord,
  balls: BallRecord[],
  scorecard: MatchScorecard,
  leaderboard: LeaderboardEntry[]
) {
  const activeInn = scorecard.innings[scorecard.currentInnings - 1];
  const lastBall = balls[balls.length - 1];
  return {
    matchTitle: match.title,
    venue: match.venue,
    status: scorecard.status,
    result: scorecard.resultText,
    maxOvers: match.maxOvers,
    currentInnings: scorecard.currentInnings,
    target: scorecard.target,
    requiredRuns: scorecard.requiredRuns,
    ballsRemaining: scorecard.ballsRemaining,
    requiredRunRate: scorecard.requiredRunRate,
    totalBallsRecorded: balls.length,
    latestBall: lastBall
      ? {
          seq: lastBall.seq,
          innings: lastBall.innings,
          over: lastBall.over,
          ballInOver: lastBall.ballInOver,
          batter: lastBall.batter,
          bowler: lastBall.bowler,
          totalRuns: lastBall.totalRuns,
          isWicket: lastBall.isWicket,
          wicketType: lastBall.wicketType,
        }
      : null,
    activeScore: {
      team: activeInn.battingTeam,
      runs: activeInn.runs,
      wickets: activeInn.wickets,
      overs: activeInn.overs,
      runRate: activeInn.runRate,
      extras: activeInn.extras,
      fours: activeInn.fours,
      sixes: activeInn.sixes,
      dotBalls: activeInn.dotBalls,
    },
    inningsBreakdown: scorecard.innings.map((i) => ({
      innings: i.innings,
      battingTeam: i.battingTeam,
      bowlingTeam: i.bowlingTeam,
      runs: i.runs,
      wickets: i.wickets,
      overs: i.overs,
      runRate: i.runRate,
      extras: i.extras,
      fours: i.fours,
      sixes: i.sixes,
      dotBalls: i.dotBalls,
      batters: i.batters,
      bowlers: i.bowlers,
      fallOfWickets: i.fallOfWickets,
      overSummaries: i.overSummaries.map((o) => ({
        over: o.over,
        runs: o.runs,
        wickets: o.wickets,
        bowler: o.bowler,
      })),
    })),
    topScorer: scorecard.topScorer,
    bestBowler: scorecard.bestBowler,
    leaderboardTop5: leaderboard.slice(0, 5).map((l) => ({
      rank: l.rank,
      name: l.userName,
      points: l.points,
      predictions: l.predictions,
    })),
  };
}

function answerFromFacts(
  q: string,
  match: MatchRecord,
  balls: BallRecord[],
  scorecard: MatchScorecard,
  leaderboard: LeaderboardEntry[]
): AskResponse {
  const activeInn = scorecard.innings[scorecard.currentInnings - 1];
  const allBatters = scorecard.innings.flatMap((i) => i.batters);
  const allBowlers = scorecard.innings.flatMap((i) => i.bowlers);
  const totalFours = scorecard.innings.reduce((s, i) => s + i.fours, 0);
  const totalSixes = scorecard.innings.reduce((s, i) => s + i.sixes, 0);
  const totalWickets = scorecard.innings.reduce((s, i) => s + i.wickets, 0);
  const totalExtras = scorecard.innings.reduce((s, i) => s + i.extras, 0);
  const totalDots = scorecard.innings.reduce((s, i) => s + i.dotBalls, 0);
  const lastBall = balls[balls.length - 1];

  // Specific player lookup (batter or bowler mentioned by full or last name)
  const matchedBatter = allBatters.find((b) => {
    const parts = b.name.toLowerCase().split(' ');
    return q.includes(b.name.toLowerCase()) || parts.some((p) => p.length > 3 && q.includes(p));
  });
  const matchedBowler = allBowlers.find((b) => {
    const parts = b.name.toLowerCase().split(' ');
    return q.includes(b.name.toLowerCase()) || parts.some((p) => p.length > 3 && q.includes(p));
  });

  if (/\b(top scorer|most runs|highest score|leading run|best batter|best batsman|orange cap)\b/.test(q)) {
    const top = scorecard.topScorer;
    if (!top) {
      return {
        answer: 'No batting stats are recorded yet.',
        grounded: true,
        refused: true,
        source: 'grounded-engine',
        factsUsed: ['batters:empty'],
        seq: scorecard.seq,
      };
    }
    return {
      answer: `${top.name} is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`topScorer:${top.name}:${top.runs}(${top.balls})`],
      seq: scorecard.seq,
    };
  }

  if (/\b(best bowler|most wickets|leading wicket|top bowler|purple cap)\b/.test(q)) {
    const best = scorecard.bestBowler;
    if (!best) {
      return {
        answer: 'No bowling stats are recorded yet.',
        grounded: true,
        refused: true,
        source: 'grounded-engine',
        factsUsed: ['bowlers:empty'],
        seq: scorecard.seq,
      };
    }
    return {
      answer: `${best.name} leads the bowling with ${best.wickets}/${best.runs} in ${best.overs} overs (economy ${best.economy}).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`bestBowler:${best.name}:${best.wickets}/${best.runs}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(leaderboard|leading predictions|top fan|most points|who is winning predictions)\b/.test(q)) {
    if (leaderboard.length === 0) {
      return {
        answer: 'No settled prediction points are on the leaderboard yet.',
        grounded: true,
        refused: false,
        source: 'grounded-engine',
        factsUsed: ['leaderboard:0'],
        seq: scorecard.seq,
      };
    }
    const leader = leaderboard[0];
    return {
      answer: `${leader.userName} leads the prediction leaderboard with ${leader.points} points across ${leader.predictions} prediction${leader.predictions === 1 ? '' : 's'}.`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`leader:${leader.userName}:${leader.points}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(target|need|chase|required|how many runs to win|equation)\b/.test(q)) {
    if (scorecard.target === null) {
      return {
        answer: `No target has been set yet — ${activeInn.battingTeam} are batting first at ${activeInn.runs}/${activeInn.wickets} in ${activeInn.overs} overs.`,
        grounded: true,
        refused: false,
        source: 'grounded-engine',
        factsUsed: [`innings:1`, `score:${activeInn.runs}/${activeInn.wickets}`],
        seq: scorecard.seq,
      };
    }
    if (scorecard.status === 'completed' && scorecard.resultText) {
      return {
        answer: `Match complete: ${scorecard.resultText} (target was ${scorecard.target}).`,
        grounded: true,
        refused: false,
        source: 'grounded-engine',
        factsUsed: [`target:${scorecard.target}`, `result:${scorecard.resultText}`],
        seq: scorecard.seq,
      };
    }
    return {
      answer: `${activeInn.battingTeam} need ${scorecard.requiredRuns} runs from ${scorecard.ballsRemaining} balls to reach the target of ${scorecard.target} (RRR ${scorecard.requiredRunRate}).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`target:${scorecard.target}`, `req:${scorecard.requiredRuns}/${scorecard.ballsRemaining}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(six|sixes|6s)\b/.test(q)) {
    return {
      answer: `There have been ${totalSixes} six${totalSixes === 1 ? '' : 'es'} in the match so far (${activeInn.sixes} in the current innings).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`sixes:${totalSixes}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(four|fours|4s|boundar)\b/.test(q)) {
    return {
      answer: `Total boundaries so far: ${totalFours} fours and ${totalSixes} sixes (${totalFours + totalSixes} total).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`fours:${totalFours}`, `sixes:${totalSixes}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(extra|extras|wide|no.?ball)\b/.test(q)) {
    return {
      answer: `There have been ${totalExtras} extra runs across the match (${activeInn.extras} in the current innings).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`extras:${totalExtras}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(dot ball|dots)\b/.test(q)) {
    return {
      answer: `Bowlers have delivered ${totalDots} dot balls in the match (${activeInn.dotBalls} in the current innings).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`dots:${totalDots}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(last ball|latest|previous ball|what just happened|recent)\b/.test(q)) {
    return {
      answer: `Latest delivery (seq #${lastBall.seq}, ${lastBall.over - 1}.${lastBall.ballInOver}): ${lastBall.bowler} to ${lastBall.batter} — ${
        lastBall.isWicket ? `WICKET (${lastBall.wicketType || 'out'})` : `${lastBall.totalRuns} run${lastBall.totalRuns === 1 ? '' : 's'}`
      }. Current score: ${activeInn.battingTeam} ${activeInn.runs}/${activeInn.wickets} (${activeInn.overs} ov).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`lastSeq:${lastBall.seq}`, `score:${activeInn.runs}/${activeInn.wickets}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(fall of wicket|fow|wickets|who got out|dismissed)\b/.test(q)) {
    if (activeInn.fallOfWickets.length === 0) {
      return {
        answer: `No wickets have fallen in the current innings yet (${activeInn.battingTeam} ${activeInn.runs}/${activeInn.wickets}). Total match wickets: ${totalWickets}.`,
        grounded: true,
        refused: false,
        source: 'grounded-engine',
        factsUsed: [`wickets:${totalWickets}`],
        seq: scorecard.seq,
      };
    }
    const list = activeInn.fallOfWickets
      .map((w) => `${w.wicketNumber}-${w.score} (${w.batter}, ${w.overs} ov)`)
      .join(', ');
    return {
      answer: `Current innings fall of wickets: ${list}. Total match wickets: ${totalWickets}.`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`fow:${activeInn.fallOfWickets.length}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(run rate|crr|economy|overs|score|summary|status|who is batting|who is bowling|match)\b/.test(q)) {
    const scoreLine = `${activeInn.battingTeam} are ${activeInn.runs}/${activeInn.wickets} in ${activeInn.overs} overs (RR ${activeInn.runRate}).`;
    const crease = scorecard.currentStriker
      ? ` At the crease: ${scorecard.currentStriker}${scorecard.currentNonStriker ? ` & ${scorecard.currentNonStriker}` : ''}; bowler: ${scorecard.currentBowler}.`
      : '';
    return {
      answer: `${scoreLine}${crease}`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`score:${activeInn.runs}/${activeInn.wickets}`, `overs:${activeInn.overs}`, `rr:${activeInn.runRate}`],
      seq: scorecard.seq,
    };
  }

  if (/\b(highest over|best over|most expensive over|big over)\b/.test(q)) {
    const allOvers = scorecard.innings.flatMap((i) => i.overSummaries);
    if (allOvers.length === 0) {
      return {
        answer: 'No overs have been recorded yet.',
        grounded: true,
        refused: true,
        source: 'grounded-engine',
        factsUsed: ['overs:0'],
        seq: scorecard.seq,
      };
    }
    const topOver = [...allOvers].sort((a, b) => b.runs - a.runs)[0];
    return {
      answer: `The highest-scoring over so far is Innings ${topOver.innings}, Over ${topOver.over}, with ${topOver.runs} runs and ${topOver.wickets} wicket${topOver.wickets === 1 ? '' : 's'} (bowled by ${topOver.bowler}).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`topOver:I${topOver.innings}O${topOver.over}:${topOver.runs}`],
      seq: scorecard.seq,
    };
  }

  if (matchedBatter) {
    return {
      answer: `${matchedBatter.name} has scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}) — ${
        matchedBatter.out ? `out (${matchedBatter.dismissal})` : 'not out'
      }.`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`batter:${matchedBatter.name}:${matchedBatter.runs}(${matchedBatter.balls})`],
      seq: scorecard.seq,
    };
  }

  if (matchedBowler) {
    return {
      answer: `${matchedBowler.name} has bowling figures of ${matchedBowler.wickets}/${matchedBowler.runs} in ${matchedBowler.overs} overs (economy ${matchedBowler.economy}).`,
      grounded: true,
      refused: false,
      source: 'grounded-engine',
      factsUsed: [`bowler:${matchedBowler.name}:${matchedBowler.wickets}/${matchedBowler.runs}`],
      seq: scorecard.seq,
    };
  }

  // Honest refusal when question does not match any stored data fact
  return {
    answer: `I cannot answer "${q.slice(0, 80)}" reliably from the stored ball-by-ball data for ${match.title}. Try asking about the score, run rate, top scorer, best bowler, boundaries, extras, fall of wickets, target, latest ball, or leaderboard. (Currently ${activeInn.battingTeam} ${activeInn.runs}/${activeInn.wickets} in ${formatOvers(activeInn.legalBalls)} ov.)`,
    grounded: true,
    refused: true,
    source: 'grounded-engine',
    factsUsed: [`score:${activeInn.runs}/${activeInn.wickets}`],
    seq: scorecard.seq,
  };
}
