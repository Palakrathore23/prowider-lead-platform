export function isTestAuthorized(request: Request) {
  const key = process.env.TEST_TOOLS_KEY;
  return Boolean(key && request.headers.get("x-test-tools-key") === key);
}
