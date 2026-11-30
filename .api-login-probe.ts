import 'dotenv/config';
const BASE = 'https://dev.nosotrosonline.com';
const post = async (body: string) => {
  const r = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  const t = await r.text();
  return { status: r.status, hasToken: /idToken/.test(t), snippet: t.slice(0, 60).replace(/\s+/g, ' ') };
};
const U = process.env.SITE_USERNAME_STUDENT!;
(async () => {
  const cases: [string, string][] = [
    ['wrong password', JSON.stringify({ username: U, password: 'nope-nope-123' })],
    ['empty username', JSON.stringify({ username: '', password: 'x' })],
    ['empty password', JSON.stringify({ username: U, password: '' })],
    ['both empty', JSON.stringify({ username: '', password: '' })],
    ['unknown user', JSON.stringify({ username: 'no_such_user_qa_12345', password: 'x' })],
    ['username with spaces', JSON.stringify({ username: '   ', password: 'x' })],
    ['very long username', JSON.stringify({ username: 'a'.repeat(5000), password: 'x' })],
    ['sql-ish', JSON.stringify({ username: "' OR '1'='1", password: "' OR '1'='1" })],
    ['script tag', JSON.stringify({ username: '<script>alert(1)</script>', password: 'x' })],
    ['unicode', JSON.stringify({ username: '日本語ユーザー', password: 'x' })],
    ['missing password field', JSON.stringify({ username: U })],
    ['missing username field', JSON.stringify({ password: 'x' })],
    ['numeric types', JSON.stringify({ username: 12345, password: 67890 })],
    ['array username', JSON.stringify({ username: ['a'], password: 'x' })],
    ['empty object', '{}'],
    ['uppercased username', JSON.stringify({ username: U.toUpperCase(), password: process.env.SITE_PASSWORD_STUDENT })]
  ];
  for (const [name, body] of cases) {
    const r = await post(body);
    console.log(`${String(r.status).padEnd(3)} token=${r.hasToken ? 'Y' : 'n'}  ${name.padEnd(22)} ${r.snippet}`);
  }
})();
