export function goChapter(id: string) {
  window.location.hash = `#/ch/${id}`;
}

export function scrollToAtlas() {
  const el = document.getElementById('atlas');
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function goSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
