// The point of the pin sits on the recorded location, even for grouped reports.
export function pinSymbol(grouped) {
  const size = grouped ? 46 : 36;
  const center = grouped
    ? '<text x="20" y="21" text-anchor="middle" font-size="11" font-weight="bold" fill="white"></text>'
    : '<circle cx="20" cy="17" r="6" fill="white"/>';
  return {
    html: '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 40 44"><path d="M20 42C17 38 4 27 4 17a16 16 0 1 1 32 0c0 10-13 21-16 25Z" fill="currentColor" stroke="white" stroke-width="2"/>' + center + '</svg>',
    iconSize: [size, size], iconAnchor: [size / 2, size - 1], popupAnchor: [0, 3 - size],
  };
}

export function reportPin(count = 1) {
  const total = Number(count);
  const grouped = Number.isSafeInteger(total) && total > 1;
  const icon = pinSymbol(grouped);
  if (grouped) icon.html = icon.html.replace('</text>', (total > 999 ? '999+' : total) + '</text>');
  return icon;
}
