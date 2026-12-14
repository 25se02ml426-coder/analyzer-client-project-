import type {
  GroundingStatus,
  ProjectPlanDatabaseEntity,
  ProjectPlanDatabaseRelationship,
  ProjectPlanDocumentSpec,
  ProjectPlanUiScreenSpec,
} from '../types/project';

function createHiDpiCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }
  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (ctx.measureText(clean).width <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 3 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
): number {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let line = '';
  let drawn = 0;
  let currY = y;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      drawn++;
      if (drawn >= maxLines) {
        ctx.fillText(truncateText(ctx, `${line}...`, maxWidth), x, currY);
        return currY + lineHeight;
      }
      ctx.fillText(line, x, currY);
      currY += lineHeight;
      line = words[i];
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(truncateText(ctx, line, maxWidth), x, currY);
    currY += lineHeight;
  }
  return currY;
}

function statusColors(status?: GroundingStatus): { bg: string; border: string; text: string; dot: string } {
  if (status === 'Client Confirmed') {
    return { bg: '#ECFDF5', border: '#A7F3D0', text: '#065F46', dot: '#10B981' };
  }
  if (status === 'Pending Clarification') {
    return { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E', dot: '#F59E0B' };
  }
  return { bg: '#EFF6FF', border: '#BFDBFE', text: '#1E40AF', dot: '#3B82F6' };
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  bg: string,
  text: string,
  border?: string
): number {
  ctx.save();
  ctx.font = '600 10px "DM Sans", Arial, sans-serif';
  const w = ctx.measureText(label).width + 14;
  drawRoundedRect(ctx, x, y, w, 18, 5);
  ctx.fillStyle = bg;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = text;
  ctx.fillText(label, x + 7, y + 12.5);
  ctx.restore();
  return w;
}

export function renderSystemWorkflowDiagram(
  workflow: ProjectPlanDocumentSpec['sectionFSystemWorkflow'],
  projectTitle: string
): string {
  const width = 1120;
  const height = 540;
  const { canvas, ctx } = createHiDpiCanvas(width, height);

  // Subtle background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Header strip
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(`End-to-End System Workflow — ${truncateText(ctx, projectTitle, 640)}`, 24, 30);

  // Legend
  let lx = width - 420;
  lx += drawBadge(ctx, 'Confirmed', lx, 16, '#ECFDF5', '#065F46', '#A7F3D0') + 8;
  lx += drawBadge(ctx, 'AI Proposed', lx, 16, '#EFF6FF', '#1E40AF', '#BFDBFE') + 8;
  drawBadge(ctx, 'Pending Clarification', lx, 16, '#FFFBEB', '#92400E', '#FDE68A');

  const lanes: Array<'Users' | 'Frontend' | 'Backend' | 'Database' | 'External Services'> = [
    'Users',
    'Frontend',
    'Backend',
    'Database',
    'External Services',
  ];
  const laneX = 24;
  const laneW = (width - 48 - 4 * 12) / 5;
  const laneY = 52;
  const laneH = height - 74;

  const laneColors: Record<string, { headerBg: string; accent: string }> = {
    Users: { headerBg: '#EEF2FF', accent: '#4338CA' },
    Frontend: { headerBg: '#EFF6FF', accent: '#1E40AF' },
    Backend: { headerBg: '#F0FDF4', accent: '#15803D' },
    Database: { headerBg: '#FAF5FF', accent: '#7E22CE' },
    'External Services': { headerBg: '#FFF7ED', accent: '#C2410C' },
  };

  lanes.forEach((lane, idx) => {
    const x = laneX + idx * (laneW + 12);
    drawRoundedRect(ctx, x, laneY, laneW, laneH, 10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.stroke();

    drawRoundedRect(ctx, x, laneY, laneW, 34, 10);
    ctx.fillStyle = laneColors[lane].headerBg;
    ctx.fill();
    ctx.fillStyle = laneColors[lane].accent;
    ctx.font = '700 11px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(lane.toUpperCase(), x + 12, laneY + 21);
  });

  const nodes = workflow.diagramNodes || [];
  const nodePositions = new Map<string, { x: number; y: number; w: number; h: number }>();

  lanes.forEach((lane, laneIdx) => {
    const laneNodes = nodes.filter((n) => n.lane === lane);
    const x = laneX + laneIdx * (laneW + 12) + 12;
    const nodeW = laneW - 24;
    const nodeH = 74;
    const spacing = Math.min(24, Math.max(12, (laneH - 56 - laneNodes.length * nodeH) / Math.max(1, laneNodes.length)));

    if (laneNodes.length === 0) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = '400 11px "DM Sans", Arial, sans-serif';
      ctx.fillText('None / N/A', x + 10, laneY + 72);
    }

    laneNodes.forEach((node, nIdx) => {
      const y = laneY + 50 + nIdx * (nodeH + spacing);
      if (y + nodeH > laneY + laneH - 8) return;
      nodePositions.set(node.id, { x, y, w: nodeW, h: nodeH });

      const sc = statusColors(node.groundingStatus);
      drawRoundedRect(ctx, x, y, nodeW, nodeH, 8);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = sc.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Status dot
      ctx.beginPath();
      ctx.arc(x + 12, y + 16, 4, 0, Math.PI * 2);
      ctx.fillStyle = sc.dot;
      ctx.fill();

      ctx.fillStyle = '#0F172A';
      ctx.font = '700 11px "Plus Jakarta Sans", Arial, sans-serif';
      drawWrappedText(ctx, node.label, x + 22, y + 20, nodeW - 30, 14, 2);

      if (node.note) {
        ctx.fillStyle = '#64748B';
        ctx.font = '400 10px "DM Sans", Arial, sans-serif';
        ctx.fillText(truncateText(ctx, node.note, nodeW - 20), x + 10, y + 60);
      }
    });
  });

  // Draw edges
  const edges = workflow.diagramEdges || [];
  edges.forEach((edge, idx) => {
    const from = nodePositions.get(edge.fromId);
    const to = nodePositions.get(edge.toId);
    if (!from || !to) return;

    const sameLane = Math.abs(from.x - to.x) < 10;
    const goingRight = to.x > from.x;
    const x1 = sameLane ? from.x + from.w / 2 : goingRight ? from.x + from.w : from.x;
    const y1 = sameLane ? from.y + from.h : from.y + from.h / 2 + ((idx % 3) - 1) * 6;
    const x2 = sameLane ? to.x + to.w / 2 : goingRight ? to.x : to.x + to.w;
    const y2 = sameLane ? to.y : to.y + to.h / 2 + ((idx % 3) - 1) * 6;

    ctx.save();
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    const midX = (x1 + x2) / 2;
    ctx.bezierCurveTo(midX, y1, midX, y2, x2, y2);
    ctx.stroke();

    // Arrowhead
    const angle = Math.atan2(y2 - y1, x2 - midX || 1);
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 7 * Math.cos(angle - Math.PI / 6), y2 - 7 * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - 7 * Math.cos(angle + Math.PI / 6), y2 - 7 * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();

    if (edge.label) {
      const lxMid = (x1 + x2) / 2;
      const lyMid = (y1 + y2) / 2 - 5;
      ctx.font = '500 9px "DM Sans", Arial, sans-serif';
      const lbl = truncateText(ctx, edge.label, 95);
      const tw = ctx.measureText(lbl).width + 8;
      drawRoundedRect(ctx, lxMid - tw / 2, lyMid - 10, tw, 14, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 0.75;
      ctx.stroke();
      ctx.fillStyle = '#334155';
      ctx.fillText(lbl, lxMid - tw / 2 + 4, lyMid);
    }
    ctx.restore();
  });

  return canvas.toDataURL('image/png');
}

export function renderErDiagram(
  entities: ProjectPlanDatabaseEntity[],
  relationships: ProjectPlanDatabaseRelationship[]
): string {
  const width = 1120;
  const height = 560;
  const { canvas, ctx } = createHiDpiCanvas(width, height);

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Entity-Relationship (ER) Database Diagram', 24, 28);

  const visibleEntities = entities.slice(0, 8);
  const cols = visibleEntities.length <= 3 ? visibleEntities.length : visibleEntities.length <= 6 ? 3 : 4;
  const rows = Math.ceil(visibleEntities.length / Math.max(1, cols));
  const gapX = 22;
  const gapY = 24;
  const startX = 24;
  const startY = 48;
  const boxW = (width - 48 - (cols - 1) * gapX) / Math.max(1, cols);
  const boxH = Math.min(230, (height - 76 - (rows - 1) * gapY) / Math.max(1, rows));

  const entityBoxes = new Map<string, { x: number; y: number; w: number; h: number }>();

  visibleEntities.forEach((ent, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = startX + col * (boxW + gapX);
    const y = startY + row * (boxH + gapY);
    entityBoxes.set(ent.name.toLowerCase(), { x, y, w: boxW, h: boxH });

    drawRoundedRect(ctx, x, y, boxW, boxH, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Entity Header
    drawRoundedRect(ctx, x, y, boxW, 30, 8);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 11.5px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, ent.name, boxW - 24), x + 10, y + 19);

    // Fields
    const maxFields = Math.floor((boxH - 42) / 20);
    ent.fields.slice(0, maxFields).forEach((fld, fIdx) => {
      const fy = y + 46 + fIdx * 20;
      if (fIdx > 0) {
        ctx.strokeStyle = '#F1F5F9';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 8, fy - 13);
        ctx.lineTo(x + boxW - 8, fy - 13);
        ctx.stroke();
      }

      if (fld.keyType === 'PK' || fld.keyType === 'FK') {
        ctx.fillStyle = fld.keyType === 'PK' ? '#FEF3C7' : '#DBEAFE';
        drawRoundedRect(ctx, x + 8, fy - 10, 22, 14, 3);
        ctx.fill();
        ctx.fillStyle = fld.keyType === 'PK' ? '#92400E' : '#1E40AF';
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.fillText(fld.keyType, x + 12, fy);
      }

      ctx.fillStyle = '#1E293B';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillText(truncateText(ctx, fld.name, boxW * 0.48), x + 36, fy);

      ctx.fillStyle = '#64748B';
      ctx.font = '400 9.5px "DM Sans", Arial, sans-serif';
      const typeLabel = truncateText(ctx, fld.type, boxW * 0.34);
      const tw = ctx.measureText(typeLabel).width;
      ctx.fillText(typeLabel, x + boxW - 10 - tw, fy);
    });
  });

  // Draw relationship lines subtly along gaps
  relationships.slice(0, 10).forEach((rel, idx) => {
    const a = entityBoxes.get(rel.fromEntity.toLowerCase());
    const b = entityBoxes.get(rel.toEntity.toLowerCase());
    if (!a || !b) return;
    const ax = a.x + a.w / 2;
    const ay = a.y + a.h / 2;
    const bx = b.x + b.w / 2;
    const by = b.y + b.h / 2;

    const startPtX = ax < bx ? a.x + a.w : ax > bx ? a.x : ax;
    const startPtY = ay < by && Math.abs(ax - bx) < 30 ? a.y + a.h : ay > by && Math.abs(ax - bx) < 30 ? a.y : a.y + a.h / 2;
    const endPtX = ax < bx ? b.x : ax > bx ? b.x + b.w : bx;
    const endPtY = ay < by && Math.abs(ax - bx) < 30 ? b.y : ay > by && Math.abs(ax - bx) < 30 ? b.y + b.h : b.y + b.h / 2;

    ctx.save();
    ctx.strokeStyle = '#1E40AF';
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(startPtX, startPtY);
    ctx.lineTo(endPtX, endPtY);
    ctx.stroke();
    ctx.restore();

    const mx = (startPtX + endPtX) / 2;
    const my = (startPtY + endPtY) / 2 + ((idx % 2 === 0 ? -1 : 1) * 7);
    drawBadge(ctx, rel.cardinality, mx - 14, my - 9, '#EFF6FF', '#1E40AF', '#93C5FD');
  });

  return canvas.toDataURL('image/png');
}

export function renderArchitectureDiagram(
  arch: ProjectPlanDocumentSpec['sectionITechnicalArchitecture'],
  projectTitle: string
): string {
  const width = 1120;
  const height = 420;
  const { canvas, ctx } = createHiDpiCanvas(width, height);

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(`System Technical Architecture — ${truncateText(ctx, projectTitle, 640)}`, 24, 28);

  const cards = [
    { tier: '1. Client & UI Layer', item: arch.frontend, accent: '#1E40AF', bg: '#EFF6FF' },
    { tier: '2. Auth & Access Control', item: arch.authentication, accent: '#7C3AED', bg: '#F5F3FF' },
    { tier: '3. Application Backend', item: arch.backend, accent: '#047857', bg: '#ECFDF5' },
    { tier: '4. Data Persistence', item: arch.database, accent: '#B45309', bg: '#FFFBEB' },
    { tier: '5. APIs & Integrations', item: arch.apisAndIntegrations, accent: '#BE123C', bg: '#FFF1F2' },
    { tier: '6. Hosting & Deployment', item: arch.hostingAndDeployment, accent: '#334155', bg: '#F1F5F9' },
  ];

  const cols = 3;
  const gapX = 18;
  const gapY = 18;
  const cardW = (width - 48 - (cols - 1) * gapX) / cols;
  const cardH = 160;

  cards.forEach((c, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = 24 + col * (cardW + gapX);
    const y = 50 + row * (cardH + gapY);

    drawRoundedRect(ctx, x, y, cardW, cardH, 10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    drawRoundedRect(ctx, x, y, cardW, 30, 10);
    ctx.fillStyle = c.bg;
    ctx.fill();

    ctx.fillStyle = c.accent;
    ctx.font = '700 11px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(c.tier, x + 12, y + 19);

    const sc = statusColors(c.item.groundingStatus);
    drawBadge(ctx, c.item.groundingStatus, x + 12, y + 38, sc.bg, sc.text, sc.border);

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 12px "Plus Jakarta Sans", Arial, sans-serif';
    const nextY = drawWrappedText(ctx, c.item.recommendation, x + 12, y + 74, cardW - 24, 15, 2);

    ctx.fillStyle = '#475569';
    ctx.font = '400 10px "DM Sans", Arial, sans-serif';
    drawWrappedText(ctx, c.item.rationale, x + 12, nextY + 4, cardW - 24, 13, 3);
  });

  return canvas.toDataURL('image/png');
}

export function renderUiMockupImage(
  screen: ProjectPlanUiScreenSpec,
  projectName: string,
  clientName: string
): string {
  const width = 1080;
  const height = 620;
  const { canvas, ctx } = createHiDpiCanvas(width, height);

  // Outer frame
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, width, height);

  // Browser chrome
  drawRoundedRect(ctx, 14, 14, width - 28, height - 28, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Browser top bar
  drawRoundedRect(ctx, 14, 14, width - 28, 38, 12);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(14, 52);
  ctx.lineTo(width - 14, 52);
  ctx.stroke();

  ['#EF4444', '#F59E0B', '#10B981'].forEach((color, idx) => {
    ctx.beginPath();
    ctx.arc(36 + idx * 16, 33, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  });

  // URL pill
  drawRoundedRect(ctx, 96, 22, 460, 22, 6);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();
  ctx.fillStyle = '#64748B';
  ctx.font = '500 10.5px "JetBrains Mono", monospace';
  const slug = screen.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
  ctx.fillText(`app.${clientName.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'client'}.io/${slug}`, 108, 36.5);

  const sc = statusColors(screen.groundingStatus);
  drawBadge(ctx, screen.groundingStatus, width - 190, 24, sc.bg, sc.text, sc.border);

  const contentX = 14;
  const contentY = 52;
  const contentW = width - 28;
  const contentH = height - 66;

  // Auth screen special layout (no sidebar)
  if (screen.archetype === 'auth') {
    const leftW = Math.round(contentW * 0.44);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(contentX, contentY, leftW, contentH);

    ctx.fillStyle = '#60A5FA';
    ctx.font = '700 11px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, clientName.toUpperCase(), leftW - 48), contentX + 36, contentY + 66);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Plus Jakarta Sans", Arial, sans-serif';
    const nextY = drawWrappedText(ctx, projectName, contentX + 36, contentY + 104, leftW - 72, 28, 3);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '400 12px "DM Sans", Arial, sans-serif';
    const hlY = drawWrappedText(ctx, screen.purpose, contentX + 36, nextY + 14, leftW - 72, 18, 4);

    const highlights = screen.highlights?.length
      ? screen.highlights
      : ['Role-verified workspace access', 'Protected client & project records', 'Audit trail & session security'];
    highlights.slice(0, 4).forEach((hl, i) => {
      const hy = hlY + 26 + i * 28;
      ctx.fillStyle = '#10B981';
      ctx.beginPath();
      ctx.arc(contentX + 42, hy - 4, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '500 11px "DM Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, hl, leftW - 96), contentX + 56, hy);
    });

    // Right Auth Card
    const cardW = 420;
    const cardH = 440;
    const cardX = contentX + leftW + (contentW - leftW - cardW) / 2;
    const cardY = contentY + (contentH - cardH) / 2;
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, screen.title, cardW - 56), cardX + 28, cardY + 44);
    ctx.fillStyle = '#64748B';
    ctx.font = '400 11px "DM Sans", Arial, sans-serif';
    ctx.fillText(`Access for: ${truncateText(ctx, screen.targetUsers, cardW - 120)}`, cardX + 28, cardY + 64);

    const fields =
      screen.formFields && screen.formFields.length > 0
        ? screen.formFields
        : [
            { label: 'Work Email', fieldType: 'Email', placeholder: 'name@company.com', required: true },
            { label: 'Password', fieldType: 'Password', placeholder: '••••••••••••', required: true },
            { label: 'Account Role', fieldType: 'Select', placeholder: 'Select role', required: true },
          ];
    fields.slice(0, 4).forEach((fld, i) => {
      const fy = cardY + 92 + i * 66;
      ctx.fillStyle = '#334155';
      ctx.font = '600 11px "DM Sans", Arial, sans-serif';
      ctx.fillText(`${fld.label}${fld.required ? ' *' : ''}`, cardX + 28, fy);
      drawRoundedRect(ctx, cardX + 28, fy + 8, cardW - 56, 34, 7);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.stroke();
      ctx.fillStyle = '#94A3B8';
      ctx.font = '400 11px "DM Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, fld.placeholder || fld.fieldType, cardW - 80), cardX + 40, fy + 29);
    });

    // Primary button
    const btnY = cardY + cardH - 74;
    drawRoundedRect(ctx, cardX + 28, btnY, cardW - 56, 38, 8);
    ctx.fillStyle = '#1E40AF';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 12px "Plus Jakarta Sans", Arial, sans-serif';
    const btnTxt = truncateText(ctx, screen.primaryActionLabel || 'Sign In', cardW - 80);
    const btw = ctx.measureText(btnTxt).width;
    ctx.fillText(btnTxt, cardX + (cardW - btw) / 2, btnY + 23);

    return canvas.toDataURL('image/png');
  }

  // Customer Portal top-nav layout (no heavy admin sidebar)
  const isCustomerPortal = screen.archetype === 'customer_portal';
  const sidebarW = isCustomerPortal ? 0 : 190;

  if (!isCustomerPortal) {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(contentX, contentY, sidebarW, contentH);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 13px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, projectName, sidebarW - 28), contentX + 16, contentY + 28);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 9.5px "DM Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, clientName, sidebarW - 28), contentX + 16, contentY + 44);

    const nav = screen.navItems.length > 0 ? screen.navItems : ['Dashboard', 'Workspace', 'Records', 'Reports', 'Settings'];
    nav.slice(0, 7).forEach((item, i) => {
      const ny = contentY + 70 + i * 36;
      const active =
        (screen.archetype === 'dashboard' && i === 0) ||
        (screen.archetype === 'analytics' && item.toLowerCase().includes('report')) ||
        (screen.archetype === 'table' && i === 2) ||
        (screen.archetype === 'form' && i === 3) ||
        (screen.archetype === 'workspace' && i === 1);
      if (active) {
        drawRoundedRect(ctx, contentX + 10, ny - 16, sidebarW - 20, 28, 6);
        ctx.fillStyle = '#1E40AF';
        ctx.fill();
      }
      ctx.fillStyle = active ? '#FFFFFF' : '#CBD5E1';
      ctx.font = active ? '600 11px "DM Sans", Arial, sans-serif' : '400 11px "DM Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, item, sidebarW - 36), contentX + 20, ny + 2);
    });
  }

  // Main Area Header
  const mainX = contentX + sidebarW;
  const mainW = contentW - sidebarW;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(mainX, contentY, mainW, 56);
  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(mainX, contentY + 56);
  ctx.lineTo(mainX + mainW, contentY + 56);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 15px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(truncateText(ctx, screen.title, mainW - 320), mainX + 24, contentY + 28);
  ctx.fillStyle = '#64748B';
  ctx.font = '400 10.5px "DM Sans", Arial, sans-serif';
  ctx.fillText(truncateText(ctx, `Target Users: ${screen.targetUsers}`, mainW - 320), mainX + 24, contentY + 45);

  // Action buttons in header
  const pLabel = truncateText(ctx, screen.primaryActionLabel || 'Create', 140);
  const pBtnW = Math.max(96, ctx.measureText(pLabel).width + 26);
  drawRoundedRect(ctx, mainX + mainW - pBtnW - 22, contentY + 13, pBtnW, 30, 7);
  ctx.fillStyle = '#1E40AF';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '600 11px "DM Sans", Arial, sans-serif';
  ctx.fillText(pLabel, mainX + mainW - pBtnW - 9, contentY + 32);

  if (screen.secondaryActionLabel) {
    const sLabel = truncateText(ctx, screen.secondaryActionLabel, 120);
    const sBtnW = Math.max(82, ctx.measureText(sLabel).width + 22);
    drawRoundedRect(ctx, mainX + mainW - pBtnW - sBtnW - 32, contentY + 13, sBtnW, 30, 7);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.fillText(sLabel, mainX + mainW - pBtnW - sBtnW - 21, contentY + 32);
  }

  // Body Canvas
  const bodyX = mainX + 24;
  const bodyY = contentY + 72;
  const bodyW = mainW - 48;

  if (screen.archetype === 'dashboard' || screen.archetype === 'analytics') {
    const kpis =
      screen.kpis && screen.kpis.length > 0
        ? screen.kpis.slice(0, 4)
        : [
            { label: 'Active Items', value: '24', note: 'Live status' },
            { label: 'Pending Review', value: '6', note: 'Needs action' },
            { label: 'Completion Rate', value: '82%', note: 'This cycle' },
          ];
    const kpiGap = 14;
    const kpiW = (bodyW - (kpis.length - 1) * kpiGap) / kpis.length;
    kpis.forEach((k, i) => {
      const kx = bodyX + i * (kpiW + kpiGap);
      drawRoundedRect(ctx, kx, bodyY, kpiW, 78, 8);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.font = '600 10px "DM Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, k.label, kpiW - 20), kx + 12, bodyY + 22);
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, k.value, kpiW - 20), kx + 12, bodyY + 48);
      if (k.note) {
        ctx.fillStyle = '#1E40AF';
        ctx.font = '500 9.5px "DM Sans", Arial, sans-serif';
        ctx.fillText(truncateText(ctx, k.note, kpiW - 20), kx + 12, bodyY + 66);
      }
    });

    // Chart Panel + Table Panel
    const chartY = bodyY + 96;
    const chartW = Math.round(bodyW * 0.46);
    const panelH = 345;
    drawRoundedRect(ctx, bodyX, chartY, chartW, panelH, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 12px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, screen.chartTitle || 'Operational Trend', chartW - 28), bodyX + 16, chartY + 26);

    const series =
      screen.chartSeriesLabels && screen.chartSeriesLabels.length > 0
        ? screen.chartSeriesLabels.slice(0, 6)
        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const barGap = 14;
    const barAreaW = chartW - 40;
    const barW = Math.max(18, (barAreaW - (series.length - 1) * barGap) / series.length);
    const heights = [0.48, 0.72, 0.58, 0.88, 0.66, 0.92];
    series.forEach((lbl, idx) => {
      const bh = Math.round(210 * heights[idx % heights.length]);
      const bx = bodyX + 20 + idx * (barW + barGap);
      const by = chartY + 280 - bh;
      drawRoundedRect(ctx, bx, by, barW, bh, 5);
      ctx.fillStyle = idx % 2 === 0 ? '#1E40AF' : '#3B82F6';
      ctx.fill();
      ctx.fillStyle = '#64748B';
      ctx.font = '500 9.5px "DM Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, lbl, barW + 8), bx, chartY + 300);
    });

    // Right Table Card
    const tblX = bodyX + chartW + 16;
    const tblW = bodyW - chartW - 16;
    drawMiniTable(ctx, tblX, chartY, tblW, panelH, screen, 'Recent Records');
    return canvas.toDataURL('image/png');
  }

  if (screen.archetype === 'form' || isCustomerPortal) {
    const cardW = isCustomerPortal ? Math.min(720, bodyW) : Math.min(680, bodyW);
    const cardX = bodyX + (bodyW - cardW) / 2;
    drawRoundedRect(ctx, cardX, bodyY, cardW, 445, 10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 13px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(
      truncateText(ctx, isCustomerPortal ? `${screen.title} — Client View` : `${screen.title} Input Form`, cardW - 40),
      cardX + 22,
      bodyY + 28
    );
    ctx.fillStyle = '#64748B';
    ctx.font = '400 10.5px "DM Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, screen.layoutSummary || screen.purpose, cardW - 44), cardX + 22, bodyY + 46);

    const fields =
      screen.formFields && screen.formFields.length > 0
        ? screen.formFields.slice(0, 6)
        : [
            { label: 'Request / Record Title', fieldType: 'Text', placeholder: 'Enter title...', required: true },
            { label: 'Category / Type', fieldType: 'Dropdown', placeholder: 'Select category', required: true },
            { label: 'Target Date', fieldType: 'Date', placeholder: 'YYYY-MM-DD', required: false },
            { label: 'Detailed Notes / Description', fieldType: 'Textarea', placeholder: 'Provide requirements...', required: true },
          ];
    const twoCol = fields.length >= 4;
    fields.forEach((f, idx) => {
      const col = twoCol && idx < 4 ? idx % 2 : 0;
      const row = twoCol && idx < 4 ? Math.floor(idx / 2) : idx - (twoCol ? 2 : 0);
      const fw = twoCol && idx < 4 ? (cardW - 60) / 2 : cardW - 44;
      const fx = cardX + 22 + col * (fw + 16);
      const fy = bodyY + 72 + row * 72;
      if (fy > bodyY + 375) return;

      ctx.fillStyle = '#334155';
      ctx.font = '600 10.5px "DM Sans", Arial, sans-serif';
      ctx.fillText(`${truncateText(ctx, f.label, fw - 16)}${f.required ? ' *' : ''}`, fx, fy);

      const fh = f.fieldType.toLowerCase().includes('text') && idx >= 3 ? 52 : 34;
      drawRoundedRect(ctx, fx, fy + 8, fw, fh, 6);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.stroke();
      ctx.fillStyle = '#94A3B8';
      ctx.font = '400 10.5px "DM Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, f.placeholder || f.fieldType, fw - 20), fx + 10, fy + 29);
    });

    // Submit bar
    drawRoundedRect(ctx, cardX + cardW - 180, bodyY + 392, 158, 34, 7);
    ctx.fillStyle = '#1E40AF';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 11px "DM Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, screen.primaryActionLabel || 'Submit', 136), cardX + cardW - 164, bodyY + 413);

    return canvas.toDataURL('image/png');
  }

  if (screen.archetype === 'table') {
    // Filter toolbar
    drawRoundedRect(ctx, bodyX, bodyY, 260, 32, 7);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.stroke();
    ctx.fillStyle = '#94A3B8';
    ctx.font = '400 10.5px "DM Sans", Arial, sans-serif';
    ctx.fillText('Search records, status, owner...', bodyX + 12, bodyY + 20);

    ['All', 'Active', 'Pending', 'Completed'].forEach((chip, idx) => {
      drawBadge(
        ctx,
        chip,
        bodyX + 276 + idx * 72,
        bodyY + 7,
        idx === 0 ? '#EFF6FF' : '#F8FAFC',
        idx === 0 ? '#1E40AF' : '#475569',
        idx === 0 ? '#BFDBFE' : '#E2E8F0'
      );
    });

    drawMiniTable(ctx, bodyX, bodyY + 48, bodyW, 395, screen, screen.title);
    return canvas.toDataURL('image/png');
  }

  // Workspace archetype: Split interactive queue + detail inspector
  const leftPaneW = Math.round(bodyW * 0.56);
  drawMiniTable(ctx, bodyX, bodyY, leftPaneW, 445, screen, 'Active Workflow Items');

  const rightX = bodyX + leftPaneW + 16;
  const rightW = bodyW - leftPaneW - 16;
  drawRoundedRect(ctx, rightX, bodyY, rightW, 445, 8);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12.5px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Selected Item Inspector', rightX + 16, bodyY + 28);

  const highlights =
    screen.highlights && screen.highlights.length > 0
      ? screen.highlights
      : [
          'Inspect linked client requirements & status',
          'Update progress & assignee verification',
          'Trigger approval or export action',
        ];
  highlights.slice(0, 5).forEach((h, idx) => {
    const hy = bodyY + 56 + idx * 62;
    drawRoundedRect(ctx, rightX + 16, hy, rightW - 32, 48, 7);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();
    ctx.fillStyle = '#334155';
    ctx.font = '500 10.5px "DM Sans", Arial, sans-serif';
    drawWrappedText(ctx, h, rightX + 28, hy + 20, rightW - 56, 14, 2);
  });

  return canvas.toDataURL('image/png');
}

function drawMiniTable(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  screen: ProjectPlanUiScreenSpec,
  heading: string
) {
  drawRoundedRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(truncateText(ctx, heading, w - 32), x + 16, y + 26);

  const cols =
    screen.tableColumns && screen.tableColumns.length > 0
      ? screen.tableColumns.slice(0, 5)
      : ['Item', 'Owner', 'Status', 'Updated'];
  const rows =
    screen.tableSampleRows && screen.tableSampleRows.length > 0
      ? screen.tableSampleRows.slice(0, 6)
      : [
          ['Primary Workflow Item', 'Operations', 'Active', 'Today'],
          ['Client Verification Step', 'Client', 'Pending', 'Yesterday'],
          ['Quality & Compliance Check', 'Admin', 'Approved', '2d ago'],
        ];

  const colW = (w - 32) / cols.length;
  const headerY = y + 46;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(x + 12, headerY, w - 24, 28);
  cols.forEach((c, idx) => {
    ctx.fillStyle = '#475569';
    ctx.font = '700 10px "DM Sans", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, c.toUpperCase(), colW - 10), x + 18 + idx * colW, headerY + 18);
  });

  rows.forEach((row, rIdx) => {
    const ry = headerY + 34 + rIdx * 40;
    if (ry + 30 > y + h - 12) return;
    ctx.strokeStyle = '#F1F5F9';
    ctx.beginPath();
    ctx.moveTo(x + 12, ry + 26);
    ctx.lineTo(x + w - 12, ry + 26);
    ctx.stroke();

    cols.forEach((_, cIdx) => {
      const cellVal = row[cIdx] ?? '—';
      ctx.fillStyle = cIdx === 0 ? '#0F172A' : '#475569';
      ctx.font = cIdx === 0 ? '600 10.5px "DM Sans", Arial, sans-serif' : '400 10.5px "DM Sans", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, cellVal, colW - 12), x + 18 + cIdx * colW, ry + 14);
    });
  });
}
