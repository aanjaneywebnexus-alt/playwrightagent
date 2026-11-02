import 'dotenv/config';
import Anthropic from '@anthropic-ai/sdk';
import { fallbackParams } from '../prompt/models.js';
export async function askAI(system: string, user: string): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY)
    throw new Error('ANTHROPIC_API_KEY is not configured. Optional AI actions are disabled.');
  const model = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
  const effort = (process.env.AI_CLI_EFFORT || 'low') as 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  const r = await new Anthropic().beta.messages.create({
    model,
    max_tokens: 8000,
    ...fallbackParams(model),
    output_config: { effort },
    system,
    messages: [{ role: 'user', content: user }]
  } as Anthropic.Beta.MessageCreateParamsNonStreaming);
  if (r.stop_reason === 'refusal')
    throw new Error(`AI request declined (${r.stop_details?.category ?? 'no category'}).`);
  return (
    r.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map(b => b.text)
      .join('\n') || 'No text response returned'
  );
}
