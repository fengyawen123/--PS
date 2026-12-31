// All three layouts use the same original photograph. Only the layer placement
// and the square artboard's editable mask determine the visible crop.
function exampleBoards(img) {
  const wide = { ...sampleDoc(img), title: '横版海报', bx: 0, by: 0 };
  const mark = wide.layers[3].src;
  const paper = '#f7edd8', ink = '#133f3e';

  function type(value, size, x, y, spacing, color, bold = false, font = 'Arial') {
    return textLayer({ value, size, spacing, color, font, bold }, x, y);
  }

  // Mobile story. Keep the canoe near the lower third and preserve the
  // photograph underneath the independently adjustable contrast gradient.
  const shade = cn(576, 1024), s = ctx(shade);
  const wash = s.createLinearGradient(0, 0, 0, shade.height);
  wash.addColorStop(0, 'rgba(5,38,51,.83)');
  wash.addColorStop(.35, 'rgba(5,38,51,.52)');
  wash.addColorStop(.62, 'rgba(5,38,51,0)');
  wash.addColorStop(.80, 'rgba(5,38,51,0)');
  wash.addColorStop(1, 'rgba(3,32,43,.82)');
  s.fillStyle = wash;
  s.fillRect(0, 0, shade.width, shade.height);
  const phone = {
    name: wide.name, title: '手机竖版', bx: wide.w + 120, by: 0, w: 576, h: 1024,
    layers: [
      layer(img, '湖上独舟', -1235, -551, { w: 2400, h: 1600, adj: [-2, 5, -8, -12, 0] }),
      layer(shade, '深蓝渐变'),
      layer(mark, '山峰标志', 251, 54, { w: 74, h: 34 }),
      type('WANDER', 20, 288, 119, 8, '#ffffff', true),
      type('Still', 116, 288, 245, 0, paper, false, 'Georgia'),
      type('Waters', 116, 288, 348, 0, paper, false, 'Georgia'),
      type('CANADIAN ROCKIES', 18, 288, 952, 5, '#ffffff', true)
    ]
  };

  // Square travel print. The window lives in the source image's coordinates.
  const base = cn(1024, 1024), b = ctx(base);
  b.fillStyle = paper;
  b.fillRect(0, 0, 1024, 1024);
  const windowMask = cn(img.width, img.height), m = ctx(windowMask);
  m.fillStyle = '#ffffff';
  m.fillRect(50, 192, 904, 592);
  const sun = cn(150, 150), a = ctx(sun);
  a.fillStyle = '#f07742';
  a.beginPath();
  a.arc(75, 75, 74, 0, Math.PI * 2);
  a.fill();
  const rule = cn(904, 3), r = ctx(rule);
  r.fillStyle = ink;
  r.fillRect(0, 0, 904, 3);
  const square = {
    name: wide.name, title: '方形社媒卡', bx: phone.bx + phone.w + 120, by: 0, w: 1024, h: 1024,
    layers: [
      layer(base, '暖白纸底'),
      layer(img, '日照金山', 10, 110, { mask: windowMask, adj: [-1, 13, -18, 10, 0] }),
      layer(sun, '橙色日轮', 725, 334, { mode: 'multiply' }),
      layer(rule, '分隔线', 60, 99),
      type('WANDER', 27, 157, 59, 7, ink, true),
      type('FIELD NOTES    /    01', 24, 790, 59, 4, ink, true),
      type('ROCKIES', 174, 512, 204, 13, ink, true),
      type('ALBERTA    •    CANADA', 26, 512, 957, 8, ink, true)
    ]
  };
  return [wide, phone, square];
}
