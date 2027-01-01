function compactText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}
