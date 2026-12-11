import { Step, StepType } from './types';
import { parse } from '@babel/parser';
import postcss from 'postcss';
import JSON5 from 'json5';

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function safePath(rawPath: string): string | undefined {
  const path = rawPath.trim().replace(/\\/g, '/');
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path)) return undefined;
  const segments = path.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) return undefined;
  return segments.join('/');
}

function makeFileStep(path: string, content: string, id: number): Step | undefined {
  const safe = safePath(path);
  if (!safe) return undefined;
  if (!content.trim()) {
    if (/\.json$/i.test(safe)) throw new Error(`The AI returned invalid JSON for ${safe}: file content is empty.`);
    return undefined;
  }
  const completeContent = decodeXml(content.replace(/^\s*```(?:\w+)?\s*\n/, '').replace(/\n?```\s*$/, ''));
  if (/\.(?:[cm]?[jt]sx?)$/i.test(safe)) {
    const plugins: ('jsx' | 'typescript')[] = [];
    if (/\.tsx$/i.test(safe)) plugins.push('typescript', 'jsx');
    else if (/\.ts$/i.test(safe)) plugins.push('typescript');
    else if (/\.jsx$/i.test(safe)) plugins.push('jsx');
    try {
      parse(completeContent, { sourceType: 'unambiguous', plugins });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`The AI returned invalid syntax for ${safe}: ${detail}. No project files were changed.`);
    }
  } else if (/\.css$/i.test(safe)) {
    try {
      postcss.parse(completeContent, { from: safe });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`The AI returned invalid CSS for ${safe}: ${detail}. No project files were changed.`);
    }
  } else if (/\.json$/i.test(safe)) {
    try {
      const parsed = JSON5.parse(completeContent) as unknown;
      const assertJsonValue = (value: unknown): void => {
        if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
        if (typeof value === 'number' && Number.isFinite(value)) return;
        if (Array.isArray(value)) {
          value.forEach(assertJsonValue);
          return;
        }
        if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
          Object.values(value as Record<string, unknown>).forEach(assertJsonValue);
          return;
        }
        throw new Error('JSON5 values must also be representable in standard JSON.');
      };
      assertJsonValue(parsed);
      return {
        id,
        title: `Update ${safe}`,
        description: '',
        type: StepType.CreateFile,
        status: 'pending',
        code: JSON.stringify(parsed, null, 2),
        path: safe
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`The AI returned invalid JSON for ${safe}: ${detail}. No project files were changed.`);
    }
  }
  return {
    id,
    title: `Update ${safe}`,
    description: '',
    type: StepType.CreateFile,
    status: 'pending',
    code: completeContent,
    path: safe
  };
}

/** Extract complete file writes from Gemini's XML and modification-block formats. */
export function parseXml(
  response: string,
  firstId = 1,
  options: { onInvalidJson?: (path: string, error: Error) => void } = {}
): Step[] {
  if (typeof response !== 'string' || !response.trim()) {
    throw new Error('The AI response was empty. No project files were changed.');
  }

  const steps: Step[] = [];
  let invalidJsonCount = 0;
  const tagPattern = /<(boltAction|file)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(response)) !== null) {
    const [, tag, attributes, body] = match;
    const pathMatch = attributes.match(/(?:filePath|path)\s*=\s*(["'])(.*?)\1/i);
    if (!pathMatch) continue;
    const typeMatch = attributes.match(/type\s*=\s*(["'])(.*?)\1/i);
    if (tag.toLowerCase() === 'boltaction' && typeMatch?.[2].toLowerCase() !== 'file') continue;
    const filePath = decodeXml(pathMatch[2]);
    let step: Step | undefined;
    try {
      step = makeFileStep(filePath, body, firstId + steps.length);
    } catch (error) {
      const parsedError = error instanceof Error ? error : new Error(String(error));
      if (/\.json$/i.test(filePath) && parsedError.message.startsWith('The AI returned invalid JSON')) {
        invalidJsonCount++;
        options.onInvalidJson?.(filePath, parsedError);
        continue;
      }
      throw parsedError;
    }
    if (!step) {
      throw new Error(`The AI returned an invalid or empty file update for ${pathMatch[2]}. No files were changed.`);
    }
    steps.push(step);
  }

  if (steps.length || invalidJsonCount) return steps;

  // Some Gemini responses return one complete source file in a fenced block.
  const fenced = response.match(/```(?:jsx?|tsx?|css|json|html)\s*\n([\s\S]*?)\n```/i);
  const mentionedPath = response.match(/(?:update|file)\s+[`'"]?([\w./-]+\.(?:jsx?|tsx?|css|json|html))[`'"]?/i);
  if (fenced && mentionedPath) {
    const step = makeFileStep(mentionedPath[1], fenced[1], firstId);
    if (step) return [step];
  }

  throw new Error('The AI response contained no complete file updates. No project files were changed.');
}
