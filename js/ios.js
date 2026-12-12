// iPhone export: hand the shopping list to an Apple Shortcut that adds each
// line to Reminders, or copy it so it can be pasted into Reminders by hand
// (Reminders turns each pasted line into its own item).

export const SHORTCUT_NAME = 'Add Groceries';

export function shortcutUrl(lines, name = SHORTCUT_NAME) {
  const text = lines.join('\n');
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(text)}`;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older Safari, or not a secure context: fall back to a hidden textarea.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}
