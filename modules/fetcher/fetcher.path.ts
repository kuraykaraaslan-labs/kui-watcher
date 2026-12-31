/** "data.items[0].price" and data["a b"] as steps, or null if it is not such a path. Also used in the browser. */
export function stepsOf(path: string): string[] | null {
  const steps: string[] = [];
  const text = path.trim().replace(/^\$\.?/, '');
  const step = /\.?([^.[\]"']+)|\[(\d+)\]|\["([^"]*)"\]|\['([^']*)'\]/y;
  while (step.lastIndex < text.length) {
    const at = step.lastIndex;
    const found = step.exec(text);
    if (!found || (at === 0 && text.startsWith('.'))) return null;
    steps.push(found[1] ?? found[2] ?? found[3] ?? found[4] ?? '');
  }
  return steps;
}
