/**
 * Relay set graphics: product UI mockups (1600×1000) and wordmark logos for the
 * fictional customers. Called by generate-graphics.mjs after the standard graphics.
 * Everything here is drawn from scratch as SVG; names and numbers are made up.
 */
export default async ({ brand, png, helpers }) => {
  const { esc, markSvg, FONTS } = helpers;
  const { primary, accent, background, ink } = brand.colors;
  const F = FONTS.sans;
  const W = 1600;
  const H = 1000;
  const muted = '#6B7090';
  const line = '#E3E5EF';
  const soft = '#EEF0FA';
  const SHIFT = {
    open: { bg: '#E7E9FF', fg: '#2B2FA8', bar: primary },
    mid: { bg: '#DDF6EF', fg: '#0E6B55', bar: accent },
    close: { bg: '#FFF0DB', fg: '#8A4B00', bar: '#F29D38' },
    night: { bg: '#EDE4FF', fg: '#4B2A9A', bar: '#8A5CF0' },
    leave: { bg: '#F3F4F7', fg: '#6B7090', bar: '#B8BCCF' },
  };

  const t = (x, y, s, { size = 16, weight = 400, fill = ink, anchor = 'start', opacity = 1, family = F } = {}) =>
    `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${opacity < 1 ? ` opacity="${opacity}"` : ''}>${esc(s)}</text>`;
  const r = (x, y, w, h, fill, { rx = 8, stroke = null, sw = 1, opacity = 1 } = {}) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${sw}"` : ''}${opacity < 1 ? ` opacity="${opacity}"` : ''}/>`;
  const btn = (x, y, w, label, { fill = primary, color = '#FFFFFF', stroke = null } = {}) =>
    r(x, y, w, 40, fill, { rx: 10, stroke }) + t(x + w / 2, y + 26, label, { size: 15, weight: 600, fill: color, anchor: 'middle' });
  const avatar = (cx, cy, initials, color, size = 36) =>
    `<circle cx="${cx}" cy="${cy}" r="${size / 2}" fill="${color}"/>` + t(cx, cy + size * 0.17, initials, { size: size * 0.4, weight: 700, fill: '#FFFFFF', anchor: 'middle' });
  const check = (x, y, ok = true) =>
    `<circle cx="${x}" cy="${y}" r="11" fill="${ok ? '#DDF6EF' : '#FFE4E1'}"/>` +
    (ok
      ? `<path d="M${x - 5} ${y} l3.5 3.5 6.5 -7" fill="none" stroke="#0E8A6C" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<path d="M${x - 4} ${y - 4} l8 8 M${x + 4} ${y - 4} l-8 8" stroke="#C2412D" stroke-width="2.4" stroke-linecap="round"/>`);
  const AV = [primary, '#0E9F7E', '#E0822B', '#8A5CF0', '#D64F72', '#2E8BC0', '#5B6178', '#B7791F'];

  /** App window: sidebar with nav, top bar with title. Returns the svg prefix; content area starts at x=260, y=96. */
  const chrome = (title, subtitle, active, right = '', user = ['RO', 'Renata Oduya', 'Admin · Hollis Bay']) => {
    const nav = ['Schedule', 'Open shifts', 'Requests', 'Availability', 'Timesheets', 'Reports', 'People', 'Locations', 'Settings'];
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${background}"/>
  ${r(0, 0, 232, H, ink, { rx: 0 })}
  <g transform="translate(28 26)">${markSvg(brand, 40)}</g>
  ${t(82, 54, 'Relay', { size: 24, weight: 700, fill: '#FFFFFF' })}
  ${nav
    .map((n, i) => {
      const y = 124 + i * 50;
      const on = n === active;
      return (on ? r(16, y - 28, 200, 42, '#FFFFFF', { rx: 10, opacity: 0.12 }) : '') + `<circle cx="42" cy="${y - 7}" r="5" fill="${on ? accent : '#FFFFFF'}" opacity="${on ? 1 : 0.35}"/>` + t(60, y - 1, n, { size: 16, weight: on ? 600 : 400, fill: '#FFFFFF', opacity: on ? 1 : 0.7 });
    })
    .join('')}
  ${r(16, H - 92, 200, 68, '#FFFFFF', { rx: 12, opacity: 0.08 })}
  ${avatar(50, H - 58, user[0], primary, 36)}
  ${t(78, H - 62, user[1], { size: 14, weight: 600, fill: '#FFFFFF' })}
  ${t(78, H - 42, user[2], { size: 12, fill: '#FFFFFF', opacity: 0.6 })}
  ${r(232, 0, W - 232, 76, '#FFFFFF', { rx: 0 })}
  <line x1="232" y1="76" x2="${W}" y2="76" stroke="${line}"/>
  ${t(264, 36, title, { size: 22, weight: 700 })}
  ${t(264, 60, subtitle, { size: 14, fill: muted })}
  ${right}`;
  };

  const days = ['Mon 9', 'Tue 10', 'Wed 11', 'Thu 12', 'Fri 13', 'Sat 14', 'Sun 15'];

  // ---- 1. Weekly schedule grid -----------------------------------------------------------
  {
    const staff = [
      ['Amara Lindqvist', 'Nurse', 'AL'],
      ['Jonah Pell', 'Nurse', 'JP'],
      ['Sofia Ibarra', 'Medical assistant', 'SI'],
      ['Kenji Moralez', 'Medical assistant', 'KM'],
      ['Priya Vance', 'Front desk', 'PV'],
      ['Elliot Ward', 'Front desk', 'EW'],
      ['Hana Brooks', 'Phlebotomist', 'HB'],
      ['Luis Ferraro', 'Nurse', 'LF'],
    ];
    const plan = [
      ['open', 'open', null, 'mid', 'mid', null, null],
      [null, 'mid', 'mid', 'close', null, 'open', null],
      ['mid', null, 'open', 'open', 'close', null, null],
      ['close', 'close', null, null, 'open', 'mid', 'mid'],
      ['open', 'open', 'open', null, 'leave', null, null],
      [null, 'close', 'close', 'mid', 'mid', 'open', null],
      ['mid', 'mid', null, 'open', 'open', null, 'open'],
      [null, null, 'close', 'close', 'close', 'close', null],
    ];
    const label = { open: '7:00a – 3:00p', mid: '10:00a – 6:30p', close: '12:30p – 9:00p', night: '9:00p – 7:00a', leave: 'Time off' };
    const role = { open: 'Opening', mid: 'Mid', close: 'Closing', leave: 'Approved' };
    const x0 = 264, y0 = 176, nameW = 230, colW = 150, rowH = 78;
    let g = '';
    g += r(x0, 100, 420, 40, '#FFFFFF', { rx: 10, stroke: line });
    g += t(x0 + 16, 126, '‹   Week of March 9 – 15, 2026   ›', { size: 15, weight: 600 });
    g += r(x0 + 436, 100, 210, 40, '#FFFFFF', { rx: 10, stroke: line }) + t(x0 + 452, 126, 'Hollis Bay Clinic  ▾', { size: 15 });
    g += r(x0 + nameW, y0 - 44, colW * 7, 40, 'none');
    days.forEach((d, i) => {
      g += t(x0 + nameW + i * colW + 12, y0 - 14, d, { size: 14, weight: 600, fill: i === 3 ? primary : muted });
    });
    g += r(x0, y0, nameW + colW * 7, rowH * staff.length, '#FFFFFF', { rx: 12, stroke: line });
    staff.forEach(([name, rl, ini], ri) => {
      const y = y0 + ri * rowH;
      if (ri) g += `<line x1="${x0}" y1="${y}" x2="${x0 + nameW + colW * 7}" y2="${y}" stroke="${line}"/>`;
      g += avatar(x0 + 32, y + rowH / 2, ini, AV[ri % AV.length], 34);
      g += t(x0 + 58, y + rowH / 2 - 3, name, { size: 15, weight: 600 });
      g += t(x0 + 58, y + rowH / 2 + 17, rl, { size: 13, fill: muted });
      plan[ri].forEach((k, ci) => {
        if (!k) return;
        const s = SHIFT[k];
        const x = x0 + nameW + ci * colW + 6;
        g += r(x, y + 8, colW - 12, rowH - 16, s.bg, { rx: 8 }) + r(x, y + 8, 5, rowH - 16, s.bar, { rx: 2 });
        g += t(x + 14, y + 33, label[k], { size: 13, weight: 600, fill: s.fg });
        g += t(x + 14, y + 52, role[k], { size: 12, fill: s.fg, opacity: 0.8 });
      });
    });
    for (let i = 0; i < 8; i++) g += `<line x1="${x0 + nameW + i * colW}" y1="${y0}" x2="${x0 + nameW + i * colW}" y2="${y0 + rowH * staff.length}" stroke="${line}"/>`;
    // open shift chip
    g += r(x0 + nameW + 6 * colW + 6, y0 + 4 * rowH + 8, colW - 12, rowH - 16, '#FFFFFF', { rx: 8, stroke: primary, sw: 1.5 });
    g += t(x0 + nameW + 6 * colW + 20, y0 + 4 * rowH + 33, 'Open shift', { size: 13, weight: 700, fill: primary });
    g += t(x0 + nameW + 6 * colW + 20, y0 + 4 * rowH + 52, '2 offers', { size: 12, fill: primary });
    // footer summary
    const fy = y0 + rowH * staff.length + 22;
    const stats = [['Scheduled hours', '312 h'], ['Labor cost', '$14,820'], ['Budget', '$16,000'], ['Open shifts', '1'], ['Overtime risk', 'None']];
    stats.forEach(([k, v], i) => {
      g += t(x0 + i * 230, fy + 18, k, { size: 13, fill: muted }) + t(x0 + i * 230, fy + 44, v, { size: 20, weight: 700, fill: i === 4 ? '#0E8A6C' : ink });
    });
    const right = btn(W - 300, 18, 120, 'Auto-fill', { fill: '#FFFFFF', color: ink, stroke: line }) + btn(W - 168, 18, 136, 'Publish week');
    await png(chrome('Schedule', 'Draft · last edited 4 minutes ago', 'Schedule', right) + g + '</svg>', 'mock-schedule.png', 'Relay weekly schedule: eight clinic staff with colored opening, mid and closing shifts from Monday to Sunday, and a labor cost of $14,820 against a $16,000 budget', 'mockup');
  }

  // ---- 2. Shift swap request ---------------------------------------------------------------
  {
    let g = '';
    // faded schedule behind
    for (let i = 0; i < 8; i++) for (let j = 0; j < 7; j++) if ((i * 3 + j) % 4) g += r(500 + j * 150, 120 + i * 100, 130, 60, [SHIFT.open.bg, SHIFT.mid.bg, SHIFT.close.bg][(i + j) % 3], { rx: 8, opacity: 0.6 });
    g += r(232, 76, W - 232, H - 76, ink, { rx: 0, opacity: 0.35 });
    const px = 520, py = 130, pw = 820, ph = 760;
    g += r(px, py, pw, ph, '#FFFFFF', { rx: 20 });
    g += t(px + 40, py + 58, 'Swap request', { size: 26, weight: 700 });
    g += r(px + pw - 170, py + 34, 130, 32, '#FFF0DB', { rx: 16 }) + t(px + pw - 105, py + 56, 'Needs approval', { size: 13, weight: 600, fill: '#8A4B00', anchor: 'middle' });
    g += t(px + 40, py + 86, 'Requested by Jonah Pell · Tuesday 8:14 PM', { size: 14, fill: muted });
    const card = (x, who, ini, color, day, time, roleTxt, k) => {
      const s = SHIFT[k];
      return r(x, py + 120, 330, 170, soft, { rx: 14 }) + avatar(x + 36, py + 160, ini, color, 40) + t(x + 66, py + 156, who, { size: 16, weight: 700 }) + t(x + 66, py + 176, roleTxt, { size: 13, fill: muted }) +
        r(x + 20, py + 200, 290, 70, s.bg, { rx: 10 }) + r(x + 20, py + 200, 6, 70, s.bar, { rx: 3 }) + t(x + 40, py + 230, day, { size: 15, weight: 700, fill: s.fg }) + t(x + 40, py + 254, time, { size: 14, fill: s.fg });
    };
    g += t(px + 40, py + 112, 'GIVES UP', { size: 12, weight: 700, fill: muted });
    g += card(px + 40, 'Jonah Pell', 'JP', AV[1], 'Thursday, March 12', '12:30p – 9:00p · Closing', 'Nurse · 34 h this week', 'close');
    g += `<g transform="translate(${px + 388} ${py + 186})"><circle r="26" fill="${primary}"/><path d="M-12 -5h20l-5 -5M12 5h-20l5 5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    g += t(px + 450, py + 112, 'TAKES', { size: 12, weight: 700, fill: muted });
    g += card(px + 450, 'Luis Ferraro', 'LF', AV[7], 'Friday, March 13', '10:00a – 6:30p · Mid', 'Nurse · 30 h this week', 'mid');
    g += t(px + 40, py + 340, 'Relay checked this swap', { size: 17, weight: 700 });
    const checks = [
      ['Both people hold the Nurse role', true],
      ['No one goes over 40 hours (Jonah 34 h, Luis 30 h)', true],
      ['At least 10 hours rest between shifts', true],
      ['Luis marked Thursday evenings as available', true],
      ['Thursday close still has 2 nurses on shift', true],
    ];
    checks.forEach(([c, ok], i) => {
      g += check(px + 52, py + 378 + i * 40, ok) + t(px + 76, py + 383 + i * 40, c, { size: 15 });
    });
    g += r(px + 40, py + 590, pw - 80, 64, soft, { rx: 12 });
    g += t(px + 60, py + 618, 'Note from Jonah', { size: 13, weight: 700, fill: muted });
    g += t(px + 60, py + 640, '“Parent-teacher night on Thursday. Happy to take Luis’s Friday mid instead.”', { size: 14 });
    g += btn(px + pw - 380, py + 686, 160, 'Decline', { fill: '#FFFFFF', color: ink, stroke: line });
    g += btn(px + pw - 200, py + 686, 160, 'Approve swap');
    g += t(px + 40, py + 712, 'Both people are notified when you decide.', { size: 13, fill: muted });
    await png(chrome('Requests', '3 waiting for you', 'Requests') + g + '</svg>', 'mock-swap.png', 'Relay swap request panel: Jonah gives up a Thursday closing shift and takes Luis\'s Friday mid shift, with five automatic checks passed and Approve and Decline buttons', 'mockup');
  }

  // ---- 3. Mobile app ---------------------------------------------------------------------
  {
    const phone = (x, y, title, body, activeTab = 0) => `
      <g transform="translate(${x} ${y})">
        ${r(0, 0, 400, 820, '#0F1226', { rx: 56 })}
        ${r(14, 14, 372, 792, '#FFFFFF', { rx: 44 })}
        ${r(150, 28, 100, 26, '#0F1226', { rx: 13 })}
        ${t(40, 46, '9:41', { size: 15, weight: 700 })}
        ${t(36, 110, title, { size: 28, weight: 700 })}
        ${body}
                <line x1="14" y1="726" x2="386" y2="726" stroke="${line}"/>
        ${['Shifts', 'Open', 'Swaps', 'Me'].map((n, i) => `<circle cx="${70 + i * 87}" cy="752" r="6" fill="${i === activeTab ? primary : '#C5C8DA'}"/>` + t(70 + i * 87, 778, n, { size: 12, weight: i === activeTab ? 700 : 400, fill: i === activeTab ? primary : muted, anchor: 'middle' })).join('')}
      </g>`;
    const shiftCard = (y, day, time, where, k, tag) => {
      const s = SHIFT[k];
      return r(30, y, 340, 96, s.bg, { rx: 16 }) + r(30, y, 7, 96, s.bar, { rx: 3 }) + t(54, y + 32, day, { size: 15, weight: 700, fill: s.fg }) + t(54, y + 56, time, { size: 20, weight: 700, fill: ink }) + t(54, y + 80, where, { size: 13, fill: muted }) + (tag ? r(262, y + 14, 94, 26, '#FFFFFF', { rx: 13 }) + t(309, y + 32, tag, { size: 12, weight: 700, fill: s.fg, anchor: 'middle' }) : '');
    };
    const left = phone(300, 90, 'My shifts',
      t(36, 140, 'This week · 32 hours', { size: 14, fill: muted }) +
      shiftCard(166, 'TODAY · THURSDAY', '12:30p – 9:00p', 'Copper Kettle · Line cook', 'close', 'Clock in') +
      shiftCard(278, 'FRIDAY', '4:00p – 11:00p', 'Copper Kettle · Line cook', 'close', '') +
      shiftCard(390, 'SATURDAY', '10:00a – 4:30p', 'Copper Kettle · Prep', 'mid', 'Swap sent') +
      shiftCard(502, 'MONDAY', '7:00a – 3:00p', 'Copper Kettle · Prep', 'open', '') +
      r(30, 620, 340, 76, soft, { rx: 16 }) + t(54, 652, 'Time off · Mar 23 – 25', { size: 15, weight: 700 }) + t(54, 676, 'Approved by Marco B.', { size: 13, fill: '#0E8A6C' }));
    const right = phone(900, 90, 'Open shifts',
      t(36, 140, '3 shifts you can pick up', { size: 14, fill: muted }) +
      [['SATURDAY', '5:00p – 11:00p', 'Line cook · +$2/h weekend', 'close'], ['SUNDAY', '9:00a – 3:00p', 'Prep · brunch rush', 'open'], ['TUESDAY', '3:00p – 9:00p', 'Dish · 6 h', 'mid']]
        .map(([d, tm, w, k], i) => shiftCard(166 + i * 150, d, tm, w, k, '') + btn(54, 166 + i * 150 + 104, 140, 'Pick up') + t(214, 166 + i * 150 + 130, 'Manager approves', { size: 12, fill: muted }))
        .join('') +
      r(30, 616, 340, 86, '#E7E9FF', { rx: 16 }) + `<g transform="translate(46 636)" stroke="${primary}" fill="none" stroke-width="2"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/></g>` + t(84, 650, 'Reminder: your shift starts', { size: 14, weight: 600 }) + t(84, 672, 'in 2 hours. Tap to see details.', { size: 14, fill: muted }), 1);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${primary}"/><stop offset="1" stop-color="#1E2275"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#bg)"/>
      <circle cx="1450" cy="120" r="260" fill="${accent}" opacity="0.18"/>
      <circle cx="120" cy="900" r="220" fill="#FFFFFF" opacity="0.06"/>
      ${left}${right}</svg>`;
    await png(svg, 'mock-mobile.png', 'Two phone screens from the Relay mobile app: "My shifts" with this week\'s shifts and approved time off, and "Open shifts" with three shifts to pick up', 'mockup');
  }

  // ---- 4. Availability calendar -----------------------------------------------------------
  {
    let g = '';
    const x0 = 264, y0 = 150, cw = 128, ch = 118;
    g += t(x0, 126, 'April 2026 · Sofia Ibarra', { size: 18, weight: 700 });
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => (g += t(x0 + i * cw + 10, y0 + 10, d, { size: 13, weight: 600, fill: muted })));
    const kinds = { a: ['#DDF6EF', '#0E6B55', 'Available'], p: ['#E7E9FF', '#2B2FA8', 'Prefers mornings'], u: ['#FCE8E6', '#A3392A', 'Unavailable'], o: ['#F3F4F7', '#6B7090', 'Time off'] };
    // April 2026 starts on a Wednesday
    for (let d = 1; d <= 30; d++) {
      const idx = d + 1; // offset: Wed = column 2
      const col = idx % 7, row = Math.floor(idx / 7);
      const k = kinds[d >= 20 && d <= 24 ? 'o' : col <= 2 ? 'a' : col <= 4 ? 'u' : 'p'];
      const x = x0 + col * cw, y = y0 + 24 + row * ch;
      g += r(x + 4, y + 4, cw - 8, ch - 8, k[0], { rx: 10 });
      g += t(x + 16, y + 30, String(d), { size: 16, weight: 700, fill: k[1] });
      g += t(x + 16, y + ch - 22, k[2], { size: 12, fill: k[1] });
    }
    const sx = x0 + 7 * cw + 30, sw2 = W - sx - 32;
    g += r(sx, 110, sw2, 640, '#FFFFFF', { rx: 16, stroke: line });
    g += t(sx + 24, 150, 'Recurring availability', { size: 17, weight: 700 });
    const rules = [['Mon – Wed', 'Any time', 'a'], ['Thursday', 'Not available', 'u'], ['Friday', 'Not available', 'u'], ['Sat – Sun', 'Before 2:00 PM', 'p']];
    rules.forEach(([d, v, k], i) => {
      const y = 186 + i * 64;
      g += r(sx + 20, y, sw2 - 40, 52, kinds[k][0], { rx: 10 }) + t(sx + 36, y + 22, d, { size: 14, weight: 700, fill: kinds[k][1] }) + t(sx + 36, y + 42, v, { size: 13, fill: kinds[k][1] });
    });
    g += t(sx + 24, 476, 'Limits', { size: 17, weight: 700 });
    [['Max hours per week', '32'], ['Max shifts per day', '1'], ['Min rest between shifts', '10 h']].forEach(([k, v], i) => {
      g += t(sx + 24, 512 + i * 40, k, { size: 14, fill: muted }) + t(sx + sw2 - 24, 512 + i * 40, v, { size: 14, weight: 700, anchor: 'end' });
    });
    g += btn(sx + 20, 676, sw2 - 40, 'Edit availability');
    g += t(x0, H - 40, 'Managers see these rules while scheduling. Relay warns before you assign a shift that breaks one.', { size: 14, fill: muted });
    await png(chrome('Availability', 'Set by staff in the app · locked 14 days ahead', 'Availability') + g + '</svg>', 'mock-availability.png', 'Relay availability calendar for April 2026 with available, preferred, unavailable and time-off days, and a side panel of recurring availability rules and weekly limits', 'mockup');
  }

  // ---- 5. Labor cost report -----------------------------------------------------------------
  {
    let g = '';
    const tiles = [['Labor cost · March', '$55,100', 'of $64,000 budget', '#0E8A6C'], ['Labor % of sales', '27.4%', 'target 28%', '#0E8A6C'], ['Overtime hours', '18 h', 'down 62% vs February', '#0E8A6C'], ['Scheduled vs worked', '+1.8%', '41 h over schedule', '#B7791F']];
    tiles.forEach(([k, v, s, c], i) => {
      const x = 264 + i * 330;
      g += r(x, 104, 310, 128, '#FFFFFF', { rx: 14, stroke: line }) + t(x + 22, 140, k, { size: 14, fill: muted }) + t(x + 22, 184, v, { size: 32, weight: 700 }) + t(x + 22, 212, s, { size: 13, weight: 600, fill: c });
    });
    const cx = 264, cy = 260, cwid = 1300, chei = 520;
    g += r(cx, cy, cwid, chei + 120, '#FFFFFF', { rx: 14, stroke: line });
    g += t(cx + 24, cy + 40, 'Weekly labor cost by location', { size: 18, weight: 700 });
    const legend = [['Riverside', primary], ['Fenwick', accent], ['Old Town', '#F29D38']];
    legend.forEach(([n, c], i) => (g += r(cx + cwid - 560 + i * 136, cy + 26, 14, 14, c, { rx: 3 }) + t(cx + cwid - 540 + i * 136, cy + 38, n, { size: 13, fill: muted })));
    g += `<line x1="${cx + cwid - 152}" y1="${cy + 33}" x2="${cx + cwid - 124}" y2="${cy + 33}" stroke="${ink}" stroke-dasharray="6 4" stroke-width="2"/>` + t(cx + cwid - 116, cy + 38, 'Budget', { size: 13, fill: muted });
    const base = cy + chei + 40, top = cy + 80, max = 18000;
    const y = (v) => base - ((base - top) * v) / max;
    for (let v = 0; v <= max; v += 4500) g += `<line x1="${cx + 80}" y1="${y(v)}" x2="${cx + cwid - 24}" y2="${y(v)}" stroke="${line}"/>` + t(cx + 68, y(v) + 5, `$${v / 1000}k`, { size: 12, fill: muted, anchor: 'end' });
    const weeks = ['Feb 2', 'Feb 9', 'Feb 16', 'Feb 23', 'Mar 2', 'Mar 9', 'Mar 16', 'Mar 23'];
    const data = [[6200, 5100, 4300], [6400, 5000, 4400], [6900, 5300, 4700], [6100, 4800, 4200], [5600, 4500, 3900], [5500, 4400, 3800], [5700, 4600, 3900], [5400, 4300, 3700]];
    const gw = (cwid - 140) / weeks.length;
    weeks.forEach((w, i) => {
      const gx = cx + 100 + i * gw;
      let acc = 0;
      data[i].forEach((v, j) => {
        g += `<rect x="${gx + 18}" y="${y(acc + v)}" width="${gw - 46}" height="${y(acc) - y(acc + v)}" fill="${legend[j][1]}"${j === 2 ? ' rx="4"' : ''}/>`;
        acc += v;
      });
      g += t(gx + gw / 2 - 5, base + 24, w, { size: 12, fill: muted, anchor: 'middle' });
    });
    g += `<line x1="${cx + 90}" y1="${y(16000)}" x2="${cx + cwid - 24}" y2="${y(16000)}" stroke="${ink}" stroke-dasharray="8 6" stroke-width="2"/>` + t(cx + cwid - 30, y(16000) - 10, 'Weekly budget $16k', { size: 13, weight: 600, anchor: 'end' });
    const right = btn(W - 330, 18, 150, 'Last 8 weeks ▾', { fill: '#FFFFFF', color: ink, stroke: line }) + btn(W - 166, 18, 134, 'Export CSV');
    await png(chrome('Reports · Labor cost', 'Copper Kettle Kitchens · 3 locations', 'Reports', right, ['MB', 'Marco Belverde', 'Admin · Copper Kettle']) + g + '</svg>', 'mock-labor-report.png', 'Relay labor cost report: stacked weekly bars for three restaurant locations under a dashed $16,000 weekly budget line, with tiles for labor cost, labor percentage of sales and overtime hours', 'mockup');
  }

  // ---- 6. Time-off approvals -------------------------------------------------------------
  {
    let g = '';
    ['Pending (4)', 'Approved', 'Declined'].forEach((tab, i) => {
      g += t(264 + i * 150, 126, tab, { size: 15, weight: i === 0 ? 700 : 400, fill: i === 0 ? primary : muted });
      if (i === 0) g += r(264, 136, 104, 3, primary, { rx: 1 });
    });
    const rows = [
      ['Hana Brooks', 'HB', 'Vacation', 'Apr 6 – Apr 10', '5 days', 'Covered: 2 people available', 'ok'],
      ['Elliot Ward', 'EW', 'Personal', 'Mar 20', '1 day', 'Front desk short 1 on Fri AM', 'warn'],
      ['Amara Lindqvist', 'AL', 'Sick (logged by manager)', 'Mar 11', '1 shift', 'Open shift posted, 2 offers', 'ok'],
      ['Kenji Moralez', 'KM', 'Vacation', 'May 18 – May 22', '5 days', 'Overlaps Sofia (approved)', 'warn'],
    ];
    rows.forEach(([n, ini, type, dates, len, cover, st], i) => {
      const y = 168 + i * 150;
      g += r(264, y, 1300, 132, '#FFFFFF', { rx: 14, stroke: line });
      g += avatar(310, y + 48, ini, AV[(i * 3 + 2) % AV.length], 44);
      g += t(346, y + 44, n, { size: 17, weight: 700 }) + t(346, y + 68, type, { size: 14, fill: muted });
      g += t(640, y + 44, dates, { size: 17, weight: 600 }) + t(640, y + 68, len, { size: 14, fill: muted });
      const ok = st === 'ok';
      g += r(880, y + 26, 330, 50, ok ? '#DDF6EF' : '#FFF0DB', { rx: 10 }) + t(900, y + 57, (ok ? '✓  ' : '!  ') + cover, { size: 14, weight: 600, fill: ok ? '#0E6B55' : '#8A4B00' });
      g += btn(1240, y + 30, 120, 'Decline', { fill: '#FFFFFF', color: ink, stroke: line }) + btn(1376, y + 30, 160, 'Approve');
      g += t(346, y + 108, ['Requested Monday · balance after: 8 vacation days', 'Requested 2 days ago · balance after: 3 personal days', 'Logged this morning · sick leave does not use vacation days', 'Requested this week · balance after: 4 vacation days'][i], { size: 13, fill: muted });
    });
    await png(chrome('Time off', 'Hollis Bay Clinic · 4 requests waiting', 'Requests') + g + '</svg>', 'mock-time-off.png', 'Relay time-off approvals list with four pending requests, each showing dates, leave balance, a coverage check and Approve and Decline buttons', 'mockup');
  }

  // ---- 7. Timesheets and payroll export -----------------------------------------------------
  {
    let g = '';
    const cols = ['Employee', 'Scheduled', 'Worked', 'Breaks', 'Overtime', 'Status'];
    const cx = [290, 640, 820, 1000, 1160, 1330];
    g += r(264, 104, 1300, 640, '#FFFFFF', { rx: 14, stroke: line });
    cols.forEach((c, i) => (g += t(cx[i], 146, c, { size: 13, weight: 700, fill: muted })));
    g += `<line x1="264" y1="164" x2="1564" y2="164" stroke="${line}"/>`;
    const rows = [
      ['Dana Whitcombe', 'Site lead', '40.0', '40.5', '2.5', '0.5', 'Approved'],
      ['Ravi Okafor', 'Picker', '38.0', '38.0', '2.0', '0.0', 'Approved'],
      ['Mei Sorensen', 'Picker', '32.0', '33.8', '1.5', '0.0', 'Check: late clock-out'],
      ['Gus Albright', 'Forklift', '40.0', '44.2', '2.5', '4.2', 'Approved'],
      ['Imani Castell', 'Packer', '24.0', '24.0', '1.0', '0.0', 'Approved'],
      ['Pavel Lund', 'Packer', '36.0', '35.5', '2.0', '0.0', 'Approved'],
      ['Tess Navarro', 'Loader', '40.0', '40.0', '2.5', '0.0', 'Approved'],
    ];
    rows.forEach(([n, role, s, w, b, o, st], i) => {
      const y = 164 + i * 76;
      if (i) g += `<line x1="264" y1="${y}" x2="1564" y2="${y}" stroke="${line}"/>`;
      g += avatar(cx[0] + 18, y + 38, n.split(' ').map((p) => p[0]).join(''), AV[i % AV.length], 34);
      g += t(cx[0] + 46, y + 34, n, { size: 15, weight: 600 }) + t(cx[0] + 46, y + 54, role, { size: 13, fill: muted });
      [s, w, b, o].forEach((v, j) => (g += t(cx[j + 1], y + 44, `${v} h`, { size: 15, weight: j === 3 && v !== '0.0' ? 700 : 400, fill: j === 3 && v !== '0.0' ? '#B7791F' : ink })));
      const ok = st === 'Approved';
      g += r(cx[5], y + 22, ok ? 104 : 204, 32, ok ? '#DDF6EF' : '#FFF0DB', { rx: 16 }) + t(cx[5] + 14, y + 43, st, { size: 13, weight: 600, fill: ok ? '#0E6B55' : '#8A4B00' });
    });
    // export panel
    g += r(264, 770, 1300, 190, soft, { rx: 14 });
    g += t(292, 812, 'Export pay period March 1 – 15', { size: 18, weight: 700 });
    g += t(292, 840, '7 people · 255.0 regular hours · 4.7 overtime hours · 1 timesheet to check', { size: 14, fill: muted });
    g += t(292, 886, 'Format', { size: 13, weight: 700, fill: muted }) + r(292, 898, 300, 40, '#FFFFFF', { rx: 10, stroke: line }) + t(308, 924, 'Payroll CSV (columns mapped)  ▾', { size: 14 });
    g += t(620, 886, 'Earning codes', { size: 13, weight: 700, fill: muted }) + r(620, 898, 260, 40, '#FFFFFF', { rx: 10, stroke: line }) + t(636, 924, 'REG, OT, HOL, PTO  ▾', { size: 14 });
    g += btn(1340, 898, 196, 'Export to payroll');
    await png(chrome('Timesheets', 'Northgate Fulfillment · Building B', 'Timesheets', '', ['DW', 'Dana Whitcombe', 'Manager · Building B']) + g + '</svg>', 'mock-timesheets.png', 'Relay timesheets table comparing scheduled and worked hours, breaks and overtime for seven warehouse staff, with an export panel for a payroll CSV', 'mockup');
  }

  // ---- 8. Locations overview -------------------------------------------------------------------
  {
    let g = '';
    const locs = [
      ['Riverside', 'Restaurant · 48 staff', 98, 0, '26.8%'],
      ['Fenwick', 'Restaurant · 41 staff', 100, 0, '27.9%'],
      ['Old Town', 'Restaurant · 37 staff', 91, 2, '29.6%'],
      ['Harbor Point', 'Restaurant · 33 staff', 96, 1, '27.1%'],
      ['Commissary', 'Prep kitchen · 22 staff', 100, 0, '22.4%'],
      ['Westgate', 'Opening May 4 · 29 hired', 74, 6, '—'],
    ];
    locs.forEach(([n, sub, cov, open, pct], i) => {
      const x = 264 + (i % 3) * 438, y = 110 + Math.floor(i / 3) * 420;
      g += r(x, y, 414, 396, '#FFFFFF', { rx: 16, stroke: line });
      g += `<g transform="translate(${x + 24} ${y + 24})" stroke="${primary}" fill="none" stroke-width="2"><path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/></g>`;
      g += t(x + 60, y + 46, n, { size: 20, weight: 700 }) + t(x + 24, y + 78, sub, { size: 14, fill: muted });
      g += t(x + 24, y + 128, 'Next week covered', { size: 13, fill: muted }) + t(x + 390, y + 128, `${cov}%`, { size: 15, weight: 700, anchor: 'end', fill: cov >= 95 ? '#0E8A6C' : '#B7791F' });
      g += r(x + 24, y + 140, 366, 12, soft, { rx: 6 }) + r(x + 24, y + 140, (366 * cov) / 100, 12, cov >= 95 ? accent : '#F29D38', { rx: 6 });
      // mini week bars
      for (let d = 0; d < 7; d++) {
        const hgt = 40 + ((i * 7 + d * 13) % 60);
        g += r(x + 30 + d * 52, y + 270 - hgt, 34, hgt, d === 5 || d === 6 ? accent : primary, { rx: 5, opacity: 0.85 });
        g += t(x + 47 + d * 52, y + 292, 'MTWTFSS'[d], { size: 12, fill: muted, anchor: 'middle' });
      }
      g += `<line x1="${x + 24}" y1="${y + 314}" x2="${x + 390}" y2="${y + 314}" stroke="${line}"/>`;
      g += t(x + 24, y + 350, 'Open shifts', { size: 13, fill: muted }) + t(x + 24, y + 374, String(open), { size: 18, weight: 700, fill: open ? '#B7791F' : ink });
      g += t(x + 220, y + 350, 'Labor % of sales', { size: 13, fill: muted }) + t(x + 220, y + 374, pct, { size: 18, weight: 700 });
    });
    const right = btn(W - 186, 18, 154, 'Add location');
    await png(chrome('Locations', '6 locations · 210 people · one account', 'Locations', right, ['MB', 'Marco Belverde', 'Admin · Copper Kettle']) + g + '</svg>', 'mock-locations.png', 'Relay locations overview with six restaurant and kitchen cards, each showing next week\'s coverage, hours by day, open shifts and labor percentage of sales', 'mockup');
  }

  // ---- 9. Calendar feeds -------------------------------------------------------------------
  {
    let g = '';
    g += r(264, 110, 640, 830, '#FFFFFF', { rx: 16, stroke: line });
    g += t(296, 158, 'Your calendar feed', { size: 22, weight: 700 });
    g += t(296, 188, 'Subscribe once. Shifts update on their own when the schedule changes.', { size: 14, fill: muted });
    g += t(296, 240, 'Private feed link', { size: 13, weight: 700, fill: muted });
    g += r(296, 254, 576, 48, soft, { rx: 10 }) + t(314, 284, 'webcal://feeds.relayshifts.example/u/7f3c…/shifts.ics', { size: 14, family: 'Menlo, monospace' });
    g += btn(296, 318, 132, 'Copy link') + btn(440, 318, 170, 'Reset link', { fill: '#FFFFFF', color: ink, stroke: line });
    g += t(296, 404, 'Include in each event', { size: 13, weight: 700, fill: muted });
    [['Location and address', true], ['Role and station', true], ['Shift notes', true], ['Co-workers on the same shift', false], ['Approved time off', true]].forEach(([k, on], i) => {
      const y = 430 + i * 56;
      g += t(296, y + 22, k, { size: 16 });
      g += r(808, y, 64, 34, on ? accent : '#D5D8E6', { rx: 17 }) + `<circle cx="${on ? 855 : 825}" cy="${y + 17}" r="13" fill="#FFFFFF"/>`;
    });
    g += t(296, 750, 'Time zone', { size: 13, weight: 700, fill: muted });
    g += r(296, 764, 576, 44, '#FFFFFF', { rx: 10, stroke: line }) + t(314, 792, 'America/New_York (follows daylight saving)  ▾', { size: 14 });
    g += r(296, 830, 576, 76, '#DDF6EF', { rx: 12 }) + check(326, 868) + t(350, 862, 'Last fetched by a calendar app 6 minutes ago', { size: 14, weight: 600, fill: '#0E6B55' }) + t(350, 884, 'Feeds refresh about every 15 minutes', { size: 13, fill: '#0E6B55' });
    // calendar preview
    const cx = 940, cy = 110, cw = 624, ch = 830;
    g += r(cx, cy, cw, ch, '#FFFFFF', { rx: 16, stroke: line });
    g += t(cx + 28, cy + 48, 'Week of April 13', { size: 20, weight: 700 }) + t(cx + cw - 28, cy + 48, 'Personal calendar', { size: 13, fill: muted, anchor: 'end' });
    const dcol = (cw - 84) / 5;
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].forEach((d, i) => { g += t(cx + 70 + i * dcol + dcol / 2, cy + 92, d, { size: 13, weight: 600, fill: muted, anchor: 'middle' }); });
    for (let h = 0; h < 12; h++) {
      const y = cy + 110 + h * 58;
      g += `<line x1="${cx + 64}" y1="${y}" x2="${cx + cw - 20}" y2="${y}" stroke="${line}"/>` + t(cx + 56, y + 5, `${((h + 6) % 12) || 12}${h + 6 < 12 ? 'a' : 'p'}`, { size: 12, fill: muted, anchor: 'end' });
    }
    const ev = (day, start, len, label, sub, kind) => {
      const x = cx + 72 + day * dcol, y = cy + 110 + (start - 6) * 58, h = len * 58 - 6;
      if (kind === 'shift') return r(x, y, dcol - 10, h, '#E7E9FF', { rx: 8 }) + r(x, y, 5, h, primary, { rx: 2 }) + t(x + 12, y + 22, label, { size: 13, weight: 700, fill: '#2B2FA8' }) + t(x + 12, y + 40, sub, { size: 11, fill: '#2B2FA8' });
      return r(x, y, dcol - 10, h, '#F3F4F7', { rx: 8 }) + t(x + 10, y + 22, label, { size: 12, fill: muted });
    };
    g += ev(0, 7, 8, 'Relay: Opening', 'Hollis Bay · Nurse', 'shift');
    g += ev(1, 12, 1, 'Dentist', '', 'own');
    g += ev(2, 10, 8.5, 'Relay: Mid', 'Hollis Bay · Nurse', 'shift');
    g += ev(3, 7, 1, 'School run', '', 'own');
    g += ev(3, 9, 2, 'Relay: Training', 'Room 2', 'shift');
    g += ev(4, 12.5, 5.5, 'Relay: Closing', 'Hollis Bay · Nurse', 'shift');
    g += ev(4, 6, 1, 'Gym', '', 'own');
    await png(chrome('Calendar feeds', 'Your shifts in the calendar you already use', 'Settings', '', ['AL', 'Amara Lindqvist', 'Nurse · Hollis Bay']) + g + '</svg>', 'mock-calendar-feeds.png', 'Relay calendar feed settings with a private iCal link, toggles for what each event includes and a time zone, next to a personal week calendar showing Relay shifts among other appointments', 'mockup');
  }

  // ---- 10. Roles, permissions and single sign-on ----------------------------------------------
  {
    let g = '';
    const roles = [['Account admin', '2 people'], ['Regional manager', '3 people'], ['Location manager', '11 people'], ['Shift lead (custom)', '18 people'], ['Staff', '176 people']];
    g += r(264, 110, 420, 830, '#FFFFFF', { rx: 16, stroke: line });
    g += t(292, 156, 'Roles', { size: 20, weight: 700 });
    roles.forEach(([n, c], i) => {
      const y = 186 + i * 84, on = i === 3;
      g += r(284, y, 380, 70, on ? '#E7E9FF' : '#FFFFFF', { rx: 12, stroke: on ? primary : line, sw: on ? 1.5 : 1 });
      g += t(308, y + 31, n, { size: 16, weight: 600, fill: on ? '#2B2FA8' : ink }) + t(308, y + 54, c, { size: 13, fill: muted });
    });
    g += btn(284, 630, 180, 'New custom role', { fill: '#FFFFFF', color: primary, stroke: primary });
    g += r(284, 700, 380, 216, soft, { rx: 12 });
    g += t(308, 736, 'Two-step verification', { size: 15, weight: 700 }) + t(308, 760, 'Required for every admin and manager', { size: 13, fill: muted });
    g += check(318, 800) + t(342, 805, '16 of 16 set up', { size: 14 });
    g += t(308, 852, 'Audit log', { size: 15, weight: 700 }) + t(308, 876, 'Every change to schedules, pay rates', { size: 13, fill: muted }) + t(308, 896, 'and permissions, kept for 2 years', { size: 13, fill: muted });
    // permission matrix
    const px = 708, pw = 856;
    g += r(px, 110, pw, 480, '#FFFFFF', { rx: 16, stroke: line });
    g += t(px + 28, 156, 'Shift lead (custom)', { size: 20, weight: 700 }) + t(px + 28, 182, 'Based on Staff, with approvals for their own team', { size: 14, fill: muted });
    const perms = [['View the schedule', true], ['Edit and publish schedules', false], ['Approve swaps and open shifts', true], ['Approve time off', true], ['See pay rates and labor cost', false], ['Edit timesheets', false], ['Export to payroll', false]];
    perms.forEach(([k, on], i) => {
      const y = 214 + i * 50;
      if (i) g += `<line x1="${px + 28}" y1="${y}" x2="${px + pw - 28}" y2="${y}" stroke="${line}"/>`;
      g += t(px + 28, y + 32, k, { size: 15 });
      g += r(px + pw - 100, y + 10, 56, 30, on ? accent : '#D5D8E6', { rx: 15 }) + `<circle cx="${on ? px + pw - 59 : px + pw - 85}" cy="${y + 25}" r="11" fill="#FFFFFF"/>`;
    });
    // SSO
    g += r(px, 614, pw, 326, '#FFFFFF', { rx: 16, stroke: line });
    g += t(px + 28, 660, 'Single sign-on (SAML)', { size: 20, weight: 700 });
    g += r(px + pw - 128, 638, 100, 30, '#DDF6EF', { rx: 15 }) + t(px + pw - 78, 658, 'Active', { size: 13, weight: 700, fill: '#0E6B55', anchor: 'middle' });
    [['Identity provider', 'Your company directory (SAML 2.0)'], ['Sign-in URL', 'https://sso.larkspur.example/saml/relay'], ['Enforce for', 'Everyone except 1 break-glass admin'], ['User provisioning (SCIM)', 'On · last sync 3 minutes ago']].forEach(([k, v], i) => {
      const y = 700 + i * 58;
      g += t(px + 28, y + 20, k, { size: 13, weight: 700, fill: muted }) + t(px + 28, y + 44, v, { size: 15 });
    });
    await png(chrome('Permissions', 'Larkspur Family Clinics · Enterprise', 'Settings', '', ['RO', 'Renata Oduya', 'Admin · Larkspur']) + g + '</svg>', 'mock-permissions.png', 'Relay permission settings: a list of roles, a custom shift lead role with toggles for what it can see and approve, and single sign-on with user provisioning switched on', 'mockup');
  }

  // ---- 11. User provisioning (SCIM) sync log ---------------------------------------------------
  {
    let g = '';
    const tiles = [['Users synced', '210'], ['Created this month', '14'], ['Deactivated this month', '6'], ['Last sync', '3 min ago']];
    tiles.forEach(([k, v], i) => {
      const x = 264 + i * 330;
      g += r(x, 110, 306, 110, '#FFFFFF', { rx: 14, stroke: line }) + t(x + 24, 150, k, { size: 14, fill: muted }) + t(x + 24, 196, v, { size: 30, weight: 700, fill: i === 3 ? '#0E8A6C' : ink });
    });
    g += r(264, 246, 1296, 694, '#FFFFFF', { rx: 16, stroke: line });
    g += t(292, 292, 'Provisioning activity', { size: 20, weight: 700 }) + t(1532, 292, 'From your identity provider, newest first', { size: 13, fill: muted, anchor: 'end' });
    const cols = [292, 520, 820, 1130, 1380];
    ['Time', 'Person', 'Change', 'Location and role', 'Result'].forEach((h, i) => { g += t(cols[i], 340, h, { size: 13, weight: 700, fill: muted }); });
    const rows = [
      ['Today 09:42', 'Mira Castell', 'Created', 'Hollis Bay · Nurse', 'ok'],
      ['Today 09:42', 'Mira Castell', 'Added to group', 'Shift leads', 'ok'],
      ['Today 08:15', 'Dev Ramsey', 'Deactivated', 'Northfield · Front desk', 'ok'],
      ['Yesterday 17:03', 'Tamsin Oyelowo', 'Updated', 'Moved to Eastbrook', 'ok'],
      ['Yesterday 11:20', 'Ines Varga', 'Created', 'Eastbrook · Medical assistant', 'ok'],
      ['Mon 16:48', 'Ruth Calder', 'Updated', 'Last name changed', 'ok'],
      ['Mon 10:05', 'Paul Ferreira', 'Created', 'No matching location', 'warn'],
      ['Sun 22:30', 'Weekly full sync', '210 users checked', 'No differences', 'ok'],
    ];
    rows.forEach(([tm, who, ch, where, res], i) => {
      const y = 360 + i * 70;
      g += `<line x1="292" y1="${y}" x2="1532" y2="${y}" stroke="${line}"/>`;
      g += t(cols[0], y + 42, tm, { size: 14, fill: muted });
      g += t(cols[1], y + 42, who, { size: 15, weight: 600 });
      const chip = { Created: ['#DDF6EF', '#0E6B55'], Deactivated: ['#FFE4E1', '#B0352A'], Updated: ['#E7E9FF', '#2B2FA8'], 'Added to group': ['#EDE4FF', '#4B2A9A'] }[ch] ?? [soft, muted];
      g += r(cols[2], y + 20, Math.max(96, ch.length * 9 + 24), 32, chip[0], { rx: 16 }) + t(cols[2] + 14, y + 41, ch, { size: 13, weight: 700, fill: chip[1] });
      g += t(cols[3], y + 42, where, { size: 14 });
      g += res === 'ok' ? check(cols[4] + 11, y + 36) + t(cols[4] + 32, y + 42, 'Applied', { size: 14, fill: '#0E6B55' }) : r(cols[4], y + 20, 150, 32, '#FFF0DB', { rx: 16 }) + t(cols[4] + 14, y + 41, 'Needs a location', { size: 13, weight: 700, fill: '#8A4B00' });
    });
    const right = btn(W - 200, 18, 168, 'Sync now');
    await png(chrome('User provisioning', 'SCIM 2.0 · connected to your identity provider', 'People', right, ['RO', 'Renata Oduya', 'Admin · Larkspur']) + g + '</svg>', 'mock-provisioning.png', 'Relay user provisioning log: tiles for users synced, created and deactivated, and a table of people created, updated and deactivated from the identity provider, one needing a location', 'mockup');
  }

  // ---- 12. Auto-fill with explanations ------------------------------------------------------------
  {
    let g = '';
    for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) {
      const k = ['open', 'mid', 'close'][(i * 2 + j) % 3];
      if ((i + j) % 5 !== 1) g += r(264 + j * 120, 110 + i * 92, 108, 74, SHIFT[k].bg, { rx: 8 }) + r(264 + j * 120, 110 + i * 92, 4, 74, SHIFT[k].bar, { rx: 2 });
      else g += r(264 + j * 120, 110 + i * 92, 108, 74, '#FFFFFF', { rx: 8, stroke: primary, sw: 1.5 }) + t(318 + j * 120, 153 + i * 92, 'Filled', { size: 12, weight: 700, fill: primary, anchor: 'middle' });
    }
    const px = 1132, pw = 432;
    g += r(px, 96, pw, 860, '#FFFFFF', { rx: 0, stroke: line });
    g += t(px + 28, 140, 'Auto-fill results', { size: 22, weight: 700 });
    g += t(px + 28, 166, '14 open shifts filled in 2.4 seconds', { size: 14, fill: muted });
    [['Weekends spread', '0.9', 'Fairness score'], ['Closing shifts', '±1', 'Per person']].forEach(([k, v, s], i) => {
      const x = px + 28 + i * 196;
      g += r(x, 190, 180, 100, soft, { rx: 12 }) + t(x + 18, 222, k, { size: 13, fill: muted }) + t(x + 18, 260, v, { size: 26, weight: 700 }) + t(x + 18, 280, s, { size: 12, fill: muted });
    });
    g += t(px + 28, 336, 'Why Sofia got Saturday 10a – 6:30p', { size: 16, weight: 700 });
    [['Available and prefers Saturdays', true], ['Has the Front desk skill', true], ['Under 40 hours this week (32 h)', true], ['11 h rest since her last shift', true], ['Fewest weekend shifts this month', true]].forEach(([k], i) => {
      const y = 366 + i * 46;
      g += check(px + 40, y + 12) + t(px + 62, y + 18, k, { size: 14 });
    });
    g += t(px + 28, 626, 'Also considered', { size: 16, weight: 700 });
    [['Kenji M.', 'Already at 39 h'], ['Elliot W.', 'Unavailable Saturday'], ['Priya V.', 'Time off approved']].forEach(([n, why], i) => {
      const y = 650 + i * 56;
      g += avatar(px + 46, y + 20, n.split(' ').map((s) => s[0]).join(''), AV[(i + 3) % AV.length], 32) + t(px + 72, y + 16, n, { size: 14, weight: 600 }) + t(px + 72, y + 36, why, { size: 13, fill: muted });
    });
    g += btn(px + 28, 850, 180, 'Keep all 14') + btn(px + 220, 850, 184, 'Review one by one', { fill: '#FFFFFF', color: ink, stroke: line });
    const right = btn(W - 168, 18, 136, 'Publish week');
    await png(chrome('Schedule', 'Auto-fill finished · review before publishing', 'Schedule', right) + g + '</svg>', 'mock-auto-fill.png', 'Relay auto-fill results panel: fourteen open shifts filled in 2.4 seconds, fairness scores, and the reasons one person was chosen for a Saturday shift and others were not', 'mockup');
  }

  // ---- 13. Overnight shifts and overtime ---------------------------------------------------------
  {
    let g = '';
    g += r(264, 110, 1296, 470, '#FFFFFF', { rx: 16, stroke: line });
    g += t(292, 156, 'Overnight shifts are split at midnight', { size: 20, weight: 700 });
    g += t(292, 184, 'Week ends Sunday 11:59 PM · overtime after 40 hours · Jonah Pell, night shifts 10p – 6a', { size: 14, fill: muted });
    const x0 = 300, dw = 168;
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => {
      g += t(x0 + i * dw + dw / 2, 236, d, { size: 14, weight: 600, fill: muted, anchor: 'middle' });
      g += `<line x1="${x0 + i * dw}" y1="250" x2="${x0 + i * dw}" y2="470" stroke="${line}"/>`;
      g += t(x0 + i * dw + 4, 466, 'midnight', { size: 11, fill: muted, opacity: 0.8 });
    });
    g += r(x0 + 7 * dw, 250, 1532 - x0 - 7 * dw, 220, soft, { rx: 0 }) + t(x0 + 7 * dw + 12, 236, 'Next week', { size: 14, weight: 600, fill: muted });
    g += `<line x1="${x0 + 7 * dw}" y1="250" x2="${x0 + 7 * dw}" y2="470" stroke="${accent}" stroke-width="3" stroke-dasharray="6 6"/>`;
    g += t(x0 + 7 * dw - 8, 500, 'Week boundary', { size: 13, weight: 700, fill: '#0E6B55', anchor: 'end' });
    const ph = dw / 24;
    [0, 1, 2, 3, 4, 6].forEach((d, i) => {
      const x = x0 + d * dw + 22 * ph, y = 300 + (i % 2) * 70;
      if (d === 6) {
        g += r(x, y, 2 * ph + 2, 54, SHIFT.night.bg, { rx: 6 }) + r(x, y, 4, 54, SHIFT.night.bar, { rx: 2 });
        g += r(x + 2 * ph + 4, y, 6 * ph - 4, 54, SHIFT.mid.bg, { rx: 6 }) + t(x + 2 * ph + 10, y + 24, '6 h', { size: 13, weight: 700, fill: SHIFT.mid.fg });
        g += t(x - 6, y + 24, '2 h', { size: 13, weight: 700, fill: SHIFT.night.fg, anchor: 'end' });
      } else {
        g += r(x, y, 8 * ph, 54, SHIFT.night.bg, { rx: 8 }) + r(x, y, 4, 54, SHIFT.night.bar, { rx: 2 });
        g += t(x + 12, y + 24, '8 h', { size: 13, weight: 700, fill: SHIFT.night.fg }) + t(x + 12, y + 42, '10p – 6a', { size: 11, fill: SHIFT.night.fg });
      }
    });
    g += t(292, 548, 'Sunday 10:00 PM – Monday 6:00 AM: 2 hours belong to this week and 6 hours to next week.', { size: 15 });
    // before/after
    [['Before 5.9.1', '40.0 h regular · 8.0 h overtime', 'All 8 Sunday-night hours counted this week', '#FFE4E1', '#B0352A', false], ['Now', '40.0 h regular · 2.0 h overtime', 'Hours after midnight count toward next week', '#DDF6EF', '#0E6B55', true]].forEach(([k, v, s, bg, fg, ok], i) => {
      const x = 264 + i * 660;
      g += r(x, 610, 636, 200, bg, { rx: 16 });
      g += t(x + 28, 654, k, { size: 15, weight: 700, fill: fg }) + t(x + 28, 704, v, { size: 26, weight: 700 }) + check(x + 40, 754, ok) + t(x + 62, 760, s, { size: 15, fill: fg });
    });
    g += r(264, 836, 1296, 100, soft, { rx: 14 }) + t(292, 878, 'Open timesheets were recalculated automatically', { size: 16, weight: 700 }) + t(292, 906, 'Exported a pay period between October 1 and November 9? Check its overtime column against the timesheet history.', { size: 14, fill: muted });
    await png(chrome('Timesheets', 'Overtime rules · Northgate Fulfillment', 'Timesheets', '', ['DW', 'Dana Whitcombe', 'Manager · Building B']) + g + '</svg>', 'mock-overtime.png', 'Relay timesheet diagram of night shifts from 10 PM to 6 AM, with the Sunday shift split at midnight across the week boundary: 8 overtime hours before the fix, 2 now', 'mockup');
  }

  // ---- 14. Daylight saving in calendar feeds ---------------------------------------------------------
  {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
      <defs><linearGradient id="dst" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${primary}"/><stop offset="1" stop-color="#1E2275"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#dst)"/>
      <circle cx="1460" cy="140" r="240" fill="${accent}" opacity="0.18"/>
      ${t(120, 150, 'Calendar feeds and daylight saving', { size: 48, weight: 700, fill: '#FFFFFF' })}
      ${t(120, 200, 'The same Monday opening shift, the week after the clocks change', { size: 22, fill: '#FFFFFF', opacity: 0.75 })}
      ${[['Before 5.2.3', 'Floating time, no time zone rules', '6:00 AM', 'One hour early', false], ['Now', 'Full time zone data in every feed', '7:00 AM', 'Matches the schedule', true]]
        .map(([k, s, time, verdict, ok], i) => {
          const x = 120 + i * 700;
          const clock = (cx, cy, hr) => `<circle cx="${cx}" cy="${cy}" r="92" fill="#FFFFFF"/><circle cx="${cx}" cy="${cy}" r="92" fill="none" stroke="${ok ? accent : '#F29D38'}" stroke-width="8"/>` +
            Array.from({ length: 12 }, (_, h) => { const a = (h / 12) * Math.PI * 2; return `<line x1="${cx + Math.sin(a) * 74}" y1="${cy - Math.cos(a) * 74}" x2="${cx + Math.sin(a) * 82}" y2="${cy - Math.cos(a) * 82}" stroke="${ink}" stroke-width="3"/>`; }).join('') +
            `<line x1="${cx}" y1="${cy}" x2="${cx + Math.sin((hr / 12) * Math.PI * 2) * 48}" y2="${cy - Math.cos((hr / 12) * Math.PI * 2) * 48}" stroke="${ink}" stroke-width="8" stroke-linecap="round"/><line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - 70}" stroke="${ink}" stroke-width="5" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="7" fill="${ink}"/>`;
          return r(x, 270, 660, 620, '#FFFFFF', { rx: 28 }) +
            t(x + 44, 334, k, { size: 18, weight: 700, fill: ok ? '#0E6B55' : '#B0352A' }) +
            t(x + 44, 372, s, { size: 22, weight: 600 }) +
            clock(x + 160, 560, ok ? 7 : 6) +
            r(x + 300, 470, 320, 120, ok ? '#E7E9FF' : '#FFF0DB', { rx: 14 }) + r(x + 300, 470, 6, 120, ok ? primary : '#F29D38', { rx: 3 }) +
            t(x + 326, 510, 'MONDAY · OPENING', { size: 14, weight: 700, fill: ok ? '#2B2FA8' : '#8A4B00' }) + t(x + 326, 552, `${time} – ${ok ? '3:00 PM' : '2:00 PM'}`, { size: 26, weight: 700 }) + t(x + 326, 576, 'Hollis Bay Clinic', { size: 14, fill: muted }) +
            check(x + 60, 790, ok) + t(x + 84, 798, verdict, { size: 22, weight: 600, fill: ok ? '#0E6B55' : '#B0352A' });
        })
        .join('')}
    </svg>`;
    await png(svg, 'mock-daylight-saving.png', 'Before and after comparison of a Monday opening shift in a calendar app the week after daylight saving: before the fix it showed at 6:00 AM, one hour early; now it shows at 7:00 AM as scheduled', 'mockup');
  }

  // ---- 15. Open shifts with offers (manager view) ----------------------------------------------------
  {
    let g = '';
    g += r(264, 110, 560, 830, '#FFFFFF', { rx: 16, stroke: line });
    g += t(292, 156, 'Open shifts this week', { size: 20, weight: 700 });
    const shifts = [['Sat 14 · 5:00p – 11:00p', 'Line cook · Riverside', 3, 'close', true], ['Sun 15 · 9:00a – 3:00p', 'Prep · Commissary', 1, 'open', false], ['Tue 17 · 3:00p – 9:00p', 'Dish · Old Town', 0, 'mid', false], ['Wed 18 · 4:00p – 11:00p', 'Server · Harbor Point', 2, 'close', false]];
    shifts.forEach(([when, what, offers, k, on], i) => {
      const y = 186 + i * 120, s = SHIFT[k];
      g += r(284, y, 520, 100, on ? '#E7E9FF' : '#FFFFFF', { rx: 12, stroke: on ? primary : line, sw: on ? 1.5 : 1 }) + r(284, y, 6, 100, s.bar, { rx: 3 });
      g += t(310, y + 38, when, { size: 16, weight: 700 }) + t(310, y + 66, what, { size: 14, fill: muted });
      g += r(664, y + 32, 120, 34, offers ? '#DDF6EF' : '#F3F4F7', { rx: 17 }) + t(724, y + 54, offers ? `${offers} offer${offers > 1 ? 's' : ''}` : 'No offers yet', { size: 13, weight: 700, fill: offers ? '#0E6B55' : muted, anchor: 'middle' });
    });
    g += btn(284, 690, 200, 'Post an open shift');
    g += r(284, 760, 520, 156, soft, { rx: 12 }) + t(308, 796, 'When offers come in', { size: 15, weight: 700 });
    [['I pick from the offers', true], ['First eligible offer wins', false]].forEach(([k, on], i) => {
      const y = 822 + i * 40;
      g += `<circle cx="318" cy="${y + 10}" r="10" fill="#FFFFFF" stroke="${on ? primary : '#B8BCCF'}" stroke-width="2"/>` + (on ? `<circle cx="318" cy="${y + 10}" r="5" fill="${primary}"/>` : '') + t(338, y + 16, k, { size: 14 });
    });
    const px = 848, pw = 716;
    g += r(px, 110, pw, 830, '#FFFFFF', { rx: 16, stroke: line });
    g += t(px + 28, 156, 'Saturday 5:00p – 11:00p · Line cook', { size: 20, weight: 700 }) + t(px + 28, 182, 'Riverside · weekend rate +$2/h · posted yesterday', { size: 14, fill: muted });
    const offers = [['Theo Marchetti', 'TM', '31 h this week · 2 weekend shifts this month', true], ['Ines Okoro', 'IO', '38 h this week · would reach 44 h (overtime)', false], ['Sam Vidal', 'SV', '24 h this week · 0 weekend shifts this month', true]];
    offers.forEach(([n, ini, why, ok], i) => {
      const y = 214 + i * 150;
      g += r(px + 28, y, pw - 56, 130, i === 2 ? '#F7F8FD' : '#FFFFFF', { rx: 12, stroke: i === 2 ? primary : line, sw: i === 2 ? 1.5 : 1 });
      g += avatar(px + 72, y + 46, ini, AV[(i + 1) % AV.length], 44) + t(px + 108, y + 42, n, { size: 17, weight: 700 }) + t(px + 108, y + 66, `Offered ${['2 h', '5 h', '20 min'][i]} ago`, { size: 13, fill: muted });
      g += check(px + 60, y + 100, ok) + t(px + 82, y + 105, why, { size: 14, fill: ok ? ink : '#B0352A' });
      g += btn(px + pw - 180, y + 26, 124, 'Assign', ok ? {} : { fill: '#FFFFFF', color: muted, stroke: line });
    });
    g += r(px + 28, 690, pw - 56, 226, soft, { rx: 12 });
    g += t(px + 52, 728, 'Suggested: Sam Vidal', { size: 16, weight: 700 }) + t(px + 52, 756, 'Fewest weekend shifts this month and no overtime.', { size: 14, fill: muted });
    g += t(px + 52, 800, 'Everyone who offered is told the result in the app.', { size: 14 }) + t(px + 52, 828, 'The shift moves to the assigned person\'s calendar feed.', { size: 14 });
    g += btn(px + 52, 856, 200, 'Assign Sam Vidal');
    await png(chrome('Open shifts', 'Copper Kettle Kitchens · 4 open this week', 'Open shifts', '', ['MB', 'Marco Belverde', 'Admin · Copper Kettle']) + g + '</svg>', 'mock-open-shifts.png', 'Relay open shifts screen for a manager: four open shifts with offer counts, and three staff offers for a Saturday line cook shift with checks for hours and overtime and a suggested pick', 'mockup');
  }

  // ---- Customer wordmarks (fictional companies) ------------------------------------------------
  const logos = [
    ['logo-larkspur-family-clinics.png', 'Larkspur', 'FAMILY CLINICS', '#5B4BB7', 'cross'],
    ['logo-copper-kettle-kitchens.png', 'Copper Kettle', 'KITCHENS', '#B45A2A', 'kettle'],
    ['logo-northgate-fulfillment.png', 'Northgate', 'FULFILLMENT', '#1F5F8B', 'box'],
    ['logo-juniper-and-lane.png', 'Juniper & Lane', 'GOODS FOR THE HOME', '#2F6B4F', 'leaf'],
    ['logo-brightwater-senior-living.png', 'Brightwater', 'SENIOR LIVING', '#2E7FA6', 'wave'],
    ['logo-saltmarsh-aquatic-center.png', 'Saltmarsh', 'AQUATIC CENTER', '#0F7C86', 'drop'],
  ];
  const glyph = (kind, c) =>
    ({
      cross: `<rect x="22" y="6" width="20" height="52" rx="5" fill="${c}"/><rect x="6" y="22" width="52" height="20" rx="5" fill="${c}"/><circle cx="32" cy="32" r="6" fill="#fff"/>`,
      kettle: `<path d="M14 52h36c2-14-2-26-18-26S12 38 14 52z" fill="${c}"/><path d="M50 36c6-2 10 2 10 8" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"/><rect x="26" y="16" width="12" height="8" rx="3" fill="${c}"/><path d="M20 20c0-8 24-8 24 0" fill="none" stroke="${c}" stroke-width="4"/>`,
      box: `<path d="M32 6l24 12v28L32 58 8 46V18z" fill="${c}"/><path d="M8 18l24 12 24-12M32 30v28" fill="none" stroke="#fff" stroke-width="3"/>`,
      leaf: `<path d="M10 54C10 26 26 10 56 8c-2 30-18 46-46 46z" fill="${c}"/><path d="M12 52L40 24" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`,
      wave: `<circle cx="32" cy="24" r="14" fill="${c}"/><path d="M4 44c7-6 14-6 21 0s14 6 21 0 10-4 14-2M4 56c7-6 14-6 21 0s14 6 21 0 10-4 14-2" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round"/>`,
      drop: `<path d="M32 4C22 20 14 30 14 40a18 18 0 0 0 36 0C50 30 42 20 32 4z" fill="${c}"/><path d="M24 42a8 8 0 0 0 8 8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`,
    })[kind];
  for (const [file, name, sub, c, kind] of logos) {
    const w = 640, h = 220;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
      <rect width="${w}" height="${h}" fill="#FFFFFF"/>
      <g transform="translate(48 66) scale(1.4)">${glyph(kind, c)}</g>
      ${t(160, 118, name, { size: name.length > 12 ? 46 : 54, weight: 700, fill: '#20243A' })}
      ${t(162, 152, sub, { size: 17, weight: 600, fill: c })}
    </svg>`;
    await png(svg, file, `${name} logo (fictional customer)`, 'logo');
  }
};
