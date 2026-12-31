// JSON.parse keeps the last of two equal keys, so an answer could state two decisions and still pass.
// Returns the first key repeated within one object, or null. Expects text that JSON.parse accepts.
export function repeated(text) {
  const open = [];
  for (const [token, colon] of text.matchAll(
    /"(?:[^"\\]|\\.)*"(\s*:)?|[{}[\]]/g,
  )) {
    if (token === "{" || token === "[") open.push(new Set());
    else if (token === "}" || token === "]") open.pop();
    else if (colon) {
      const key = JSON.parse(token.slice(0, -colon.length));
      if (open.at(-1).has(key)) return key;
      open.at(-1).add(key);
    }
  }
  return null;
}
