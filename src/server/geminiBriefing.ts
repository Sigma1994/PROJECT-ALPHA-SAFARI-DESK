import { GoogleGenAI } from '@google/genai';
import type {
  BookingStatus,
  ConstraintViolation,
  ExecutiveSummaryResponse,
  ItineraryLeg,
  ResolutionProposal,
} from '../types/booking';

export async function generateExecutiveBriefingSummary(params: {
  runId: string;
  status: BookingStatus;
  riskScore: number;
  scenarioName: string;
  legs: ItineraryLeg[];
  violations: ConstraintViolation[];
  proposals: ResolutionProposal[];
}): Promise<ExecutiveSummaryResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured in server environment secrets. Add a valid key in Settings > Secrets to generate executive briefing enrichment.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 15000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const prompt = `Summarize this safari itinerary verification run returned by the external Safari Desk FastAPI backend for an executive boardroom briefing.
Keep it crisp, factual, and grounded strictly in the provided figures (do not invent any numbers or suppliers).

Return plain JSON with keys:
- "headline": 1 short executive sentence (<= 14 words)
- "executiveBrief": 2-3 clear sentences explaining the operational risk, financial exposure, and schedule impact
- "recommendedAction": 1 concise action sentence for the operations director

Verification payload:
${JSON.stringify(params, null, 2)}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction:
        'You write concise, boardroom-ready executive summaries for travel operations leadership. Never fabricate suppliers, amounts, or timestamps not present in the input.',
      responseMimeType: 'application/json',
    },
  });

  const text = (response.text ?? '').trim();
  let parsed: Partial<ExecutiveSummaryResponse> = {};
  try {
    parsed = JSON.parse(text) as Partial<ExecutiveSummaryResponse>;
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('Gemini returned a non-JSON briefing summary.');
    }
    parsed = JSON.parse(match[0]) as Partial<ExecutiveSummaryResponse>;
  }

  if (!parsed.headline || !parsed.executiveBrief || !parsed.recommendedAction) {
    throw new Error('Gemini briefing response missed required summary fields.');
  }

  return {
    headline: String(parsed.headline),
    executiveBrief: String(parsed.executiveBrief),
    recommendedAction: String(parsed.recommendedAction),
    generatedAtIso: new Date().toISOString(),
  };
}
