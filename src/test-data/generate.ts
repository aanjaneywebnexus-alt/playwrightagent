import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(process.env.TEST_DATA_DIR || 'fixtures/generated');
export const runTag = `QA-${new Date()
  .toISOString()
  .replace(/[-:.TZ]/g, '')
  .slice(0, 14)}-${Math.random().toString(36).slice(2, 7)}`;
function pdf(textLines: string[]): Buffer {
  const clean = (s: string) => s.replace(/[^\x20-\x7E]/g, '?').replace(/[\\()]/g, c => '\\' + c);
  const content = [
    'BT',
    '/F1 14 Tf',
    '55 760 Td',
    ...textLines.flatMap((line, i) => (i === 0 ? [`(${clean(line)}) Tj`] : ['0 -23 Td', `(${clean(line)}) Tj`])),
    'ET'
  ].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`
  ];
  let out = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const start = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(out);
}
export function generateFixtures(): Record<string, string> {
  fs.mkdirSync(root, { recursive: true });
  const result: Record<string, string> = {};
  const pdfs: [string, string, string[]][] = [
    [
      'TEST_DOCUMENT_FILE',
      'document.pdf',
      ['SYNTHETIC EDUCATION RECORD', 'ID: ' + runTag, 'Fictional Example School', 'For automated QA only']
    ],
    [
      'TEST_RESUME_FILE',
      'resume.pdf',
      [
        'SYNTHETIC RESUME',
        'Test Applicant ' + runTag,
        'Fictional professional experience: 3 years',
        'For automated QA only'
      ]
    ],
    [
      'TEST_ASSESSMENT_FILE',
      'assessment.pdf',
      ['SYNTHETIC ASSESSMENT', 'ID: ' + runTag, 'Sample evaluation artifact', 'For automated QA only']
    ]
  ];
  for (const [env, name, lines] of pdfs) {
    if (process.env[env]?.trim()) {
      const fp = path.resolve(process.env[env]!);
      if (!fs.existsSync(fp)) throw new Error(`${env} points to missing file ${fp}`);
      result[env] = fp;
      continue;
    }
    const fp = path.join(root, `${runTag}-${name}`);
    fs.writeFileSync(fp, pdf(lines));
    result[env] = fp;
  }
  if (process.env.TEST_MEDIA_FILE?.trim()) {
    const f = path.resolve(process.env.TEST_MEDIA_FILE);
    if (!fs.existsSync(f)) throw new Error('TEST_MEDIA_FILE missing: ' + f);
    result.TEST_MEDIA_FILE = f;
  } else {
    const f = path.join(root, `${runTag}-sample.mp4`);
    try {
      execFileSync(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=c=blue:s=320x240:r=15',
          '-t',
          '2',
          '-c:v',
          'mpeg4',
          '-pix_fmt',
          'yuv420p',
          '-y',
          f
        ],
        { stdio: 'pipe', timeout: 30000 }
      );
    } catch {
      throw new Error(
        'Video generation requires FFmpeg on PATH. Install FFmpeg (winget install Gyan.FFmpeg), or set TEST_MEDIA_FILE to a synthetic MP4.'
      );
    }
    result.TEST_MEDIA_FILE = f;
  }
  process.env.TEST_DOCUMENT_MATCH ||= `QA Education ${runTag}`;
  for (const [key, value] of Object.entries(result)) process.env[key] = value;
  const manifest = {
    runTag,
    documentName: process.env.TEST_DOCUMENT_MATCH,
    files: result,
    createdAt: new Date().toISOString()
  };
  fs.writeFileSync(path.join(root, `${runTag}-manifest.json`), JSON.stringify(manifest, null, 2));
  return result;
}
if (process.argv[1] && /generate\.(?:ts|js)$/.test(process.argv[1])) {
  const r = generateFixtures();
  console.log('Generated test fixtures:', Object.keys(r).join(', '));
  console.log('Directory:', root);
}
