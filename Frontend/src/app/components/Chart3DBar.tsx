import { useState, useMemo, useRef } from 'react';

interface BarGroup {
  month: string;
  approved: number;
  rejected: number;
  pending: number;
}

interface Chart3DBarProps {
  data: BarGroup[];
  onBarClick?: (month: string, type: string) => void;
}

const COLORS = {
  approved: { front: '#86EFAC', top: '#BBF7D0', side: '#4ADE80' },
  rejected: { front: '#FCA5A5', top: '#FECACA', side: '#F87171' },
  pending:  { front: '#FCD34D', top: '#FDE68A', side: '#FBBF24' },
};

const BAR_TYPES = ['approved', 'rejected', 'pending'] as const;
const LEGEND_LABELS: Record<string, string> = { approved: 'Approved', rejected: 'Rejected', pending: 'Pending' };

export function Chart3DBar({ data, onBarClick }: Chart3DBarProps) {
  const [hoveredBar, setHoveredBar] = useState<{ month: string; type: string } | null>(null);
  const [tooltip, setTooltip] = useState<{ x: number; y: number; month: string; values: BarGroup } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [clipId] = useState(() => `chartClip-${Math.random().toString(36).slice(2, 8)}`);

  // Chart dimensions
  const width = 700;
  const height = 340;
  const padding = { top: 40, right: 30, bottom: 60, left: 50 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  // 3D offset
  const depth = 8;
  const depthX = depth * 0.7;
  const depthY = depth * 0.7;

  // Calculate scales
  const maxVal = useMemo(() => {
    let max = 0;
    data.forEach(d => {
      max = Math.max(max, d.approved, d.rejected, d.pending);
    });
    return Math.ceil(max / 5) * 5 + 5;
  }, [data]);

  const groupWidth = chartW / data.length;
  const barWidth = Math.min(groupWidth * 0.2, 28);
  const barGap = Math.min(barWidth * 0.35, 8);

  // Y-axis ticks
  const yTicks = useMemo(() => {
    const step = Math.ceil(maxVal / 5);
    const ticks = [];
    for (let i = 0; i <= maxVal; i += step) ticks.push(i);
    return ticks;
  }, [maxVal]);

  const getBarHeight = (value: number) => (value / maxVal) * chartH;

  const handleMouseMove = (e: React.MouseEvent, month: string, values: BarGroup) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    setTooltip({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top - 10,
      month,
      values,
    });
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-full"
        overflow="hidden"
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => { setHoveredBar(null); setTooltip(null); }}
      >
        <defs>
          {/* Subtle gradient for the chart background */}
          <linearGradient id="gridGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--muted)" stopOpacity="0.15" />
            <stop offset="100%" stopColor="var(--muted)" stopOpacity="0.05" />
          </linearGradient>
          {/* Glow filters for hover */}
          {BAR_TYPES.map(type => (
            <filter key={type} id={`glow-${type}`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feFlood floodColor={COLORS[type].front} floodOpacity="0.3" result="color" />
              <feComposite in2="blur" operator="in" result="shadow" />
              <feMerge>
                <feMergeNode in="shadow" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          ))}
        </defs>

        {/* Background */}
        <rect x={padding.left} y={padding.top} width={chartW} height={chartH} fill="url(#gridGrad)" rx="4" />

        {/* Clip path to contain bars within chart area */}
        <clipPath id={clipId}>
          <rect x={padding.left} y={padding.top - depthY} width={chartW + depthX} height={chartH + depthY} />
        </clipPath>

        {/* Grid lines */}
        {yTicks.map(tick => {
          const y = padding.top + chartH - getBarHeight(tick);
          return (
            <g key={tick}>
              <line x1={padding.left} y1={y} x2={padding.left + chartW} y2={y}
                stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" opacity="0.5" />
              <text x={padding.left - 10} y={y + 4} textAnchor="end"
                fill="var(--muted-foreground)" fontSize="11" fontFamily="Inter, sans-serif">
                {tick}
              </text>
            </g>
          );
        })}

        {/* 3D Floor grid effect */}
        <line x1={padding.left} y1={padding.top + chartH} x2={padding.left + chartW} y2={padding.top + chartH}
          stroke="var(--border)" strokeWidth="1.5" />

        {/* Month labels - rendered outside clip so they remain visible */}
        {data.map((group, gi) => {
          const groupX = padding.left + gi * groupWidth + groupWidth / 2;
          return (
            <text key={`label-${group.month}`} x={groupX} y={padding.top + chartH + 24} textAnchor="middle"
              fill="var(--muted-foreground)" fontSize="12" fontFamily="Inter, sans-serif" fontWeight="500">
              {group.month}
            </text>
          );
        })}

        {/* Bars - clipped to chart area */}
        <g clipPath={`url(#${clipId})`}>
        {data.map((group, gi) => {
          const groupX = padding.left + gi * groupWidth + groupWidth / 2;
          const totalBarsWidth = BAR_TYPES.length * barWidth + (BAR_TYPES.length - 1) * barGap;
          const startX = groupX - totalBarsWidth / 2;

          return (
            <g key={group.month}>
              {BAR_TYPES.map((type, bi) => {
                const value = group[type];
                const bh = getBarHeight(value);
                const bx = startX + bi * (barWidth + barGap);
                const by = padding.top + chartH - bh;
                const isHovered = hoveredBar?.month === group.month && hoveredBar?.type === type;
                const colors = COLORS[type];

                return (
                  <g
                    key={type}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredBar({ month: group.month, type })}
                    onMouseMove={(e) => handleMouseMove(e, group.month, group)}
                    onMouseLeave={() => { setHoveredBar(null); setTooltip(null); }}
                    onClick={() => onBarClick?.(group.month, type)}
                    filter={isHovered ? `url(#glow-${type})` : undefined}
                    style={{ transition: 'transform 0.15s ease' }}
                  >
                    {/* Shadow on floor */}
                    <ellipse
                      cx={bx + barWidth / 2 + depthX / 2}
                      cy={padding.top + chartH + 2}
                      rx={barWidth / 2 + 2}
                      ry={3}
                      fill="rgba(0,0,0,0.08)"
                    />

                    {/* Side face (right) */}
                    <polygon
                      points={`
                        ${bx + barWidth},${by}
                        ${bx + barWidth + depthX},${by - depthY}
                        ${bx + barWidth + depthX},${padding.top + chartH - depthY}
                        ${bx + barWidth},${padding.top + chartH}
                      `}
                      fill={colors.side}
                      opacity={isHovered ? 1 : 0.85}
                    />

                    {/* Front face */}
                    <rect
                      x={bx}
                      y={by}
                      width={barWidth}
                      height={bh}
                      rx={1}
                      fill={colors.front}
                      opacity={isHovered ? 1 : 0.9}
                    />

                    {/* Front face gradient overlay for depth */}
                    <rect
                      x={bx}
                      y={by}
                      width={barWidth}
                      height={bh}
                      rx={1}
                      fill="url(#frontGrad)"
                      opacity="0.15"
                    />

                    {/* Top face */}
                    <polygon
                      points={`
                        ${bx},${by}
                        ${bx + depthX},${by - depthY}
                        ${bx + barWidth + depthX},${by - depthY}
                        ${bx + barWidth},${by}
                      `}
                      fill={colors.top}
                      opacity={isHovered ? 1 : 0.9}
                    />

                    {/* Highlight line on top-left edge */}
                    <line
                      x1={bx} y1={by}
                      x2={bx} y2={by + bh}
                      stroke="rgba(255,255,255,0.25)"
                      strokeWidth="1"
                    />

                    {/* Value label on hover */}
                    {isHovered && (
                      <text
                        x={bx + barWidth / 2 + depthX / 2}
                        y={by - depthY - 8}
                        textAnchor="middle"
                        fill={colors.front}
                        fontSize="12"
                        fontWeight="700"
                        fontFamily="Inter, sans-serif"
                      >
                        {value}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
        </g>

        {/* Gradient defs for front face */}
        <defs>
          <linearGradient id="frontGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="white" stopOpacity="0.3" />
            <stop offset="100%" stopColor="black" stopOpacity="0.05" />
          </linearGradient>
        </defs>
      </svg>

      {/* Tooltip */}
      {tooltip && (
        <div
          className="absolute pointer-events-none z-20 bg-card border border-border rounded-xl shadow-2xl px-4 py-3"
          style={{
            left: Math.min(tooltip.x, (svgRef.current?.clientWidth || 600) - 200),
            top: Math.max(tooltip.y - 100, 0),
            minWidth: 180,
          }}
        >
          <p className="text-foreground mb-2" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{tooltip.month}</p>
          {BAR_TYPES.map(type => (
            <div key={type} className="flex items-center justify-between gap-4 mb-1 last:mb-0">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLORS[type].front }} />
                <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>{LEGEND_LABELS[type]}</span>
              </div>
              <span className="text-foreground" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                {tooltip.values[type]}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Legend */}
      <div className="flex items-center justify-center gap-6 mt-2">
        {BAR_TYPES.map(type => (
          <div key={type} className="flex items-center gap-2">
            <div className="relative w-4 h-3">
              <svg viewBox="0 0 16 12" className="w-full h-full">
                <polygon points="0,4 2,2 14,2 12,4" fill={COLORS[type].top} />
                <rect x="0" y="4" width="12" height="8" fill={COLORS[type].front} rx="1" />
                <polygon points="12,4 14,2 14,10 12,12" fill={COLORS[type].side} />
              </svg>
            </div>
            <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{LEGEND_LABELS[type]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}