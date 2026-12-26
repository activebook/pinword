const SVG_NS = 'http://www.w3.org/2000/svg';

function makeSvg(size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

function addPath(svg: SVGSVGElement, d: string, fill?: string): void {
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  if (fill) path.setAttribute('fill', fill);
  svg.append(path);
}

export function createSpeakerIcon(size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M11 5 6 9H2v6h4l5 4V5Z');
  addPath(svg, 'M15.5 8.5a5 5 0 0 1 0 7');
  addPath(svg, 'M19 5a9.5 9.5 0 0 1 0 14');
  return svg;
}

export function createTrashIcon(size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M3 6h18');
  addPath(svg, 'M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2');
  addPath(svg, 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6');
  addPath(svg, 'M10 11v6');
  addPath(svg, 'M14 11v6');
  return svg;
}

export function createBookmarkIcon(filled: boolean = false, size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z', filled ? 'currentColor' : undefined);
  return svg;
}

export function createQuizIcon(size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M17.94 17.94A10.9 10.9 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94');
  addPath(svg, 'M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19');
  addPath(svg, 'M1 1l22 22');
  return svg;
}

export function createCloseIcon(size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M18 6 6 18');
  addPath(svg, 'M6 6l12 12');
  return svg;
}

export function createChevronIcon(dir: 'left' | 'right', size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, dir === 'left' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6');
  return svg;
}

export function createCheckIcon(size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M20 6 9 17l-5-5');
  return svg;
}

export function createSunIcon(size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('cx', '12');
  circle.setAttribute('cy', '12');
  circle.setAttribute('r', '4');
  svg.append(circle);
  addPath(svg, 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41');
  return svg;
}

export function createMoonIcon(size: number = 15): SVGSVGElement {
  const svg = makeSvg(size);
  addPath(svg, 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z');
  return svg;
}
