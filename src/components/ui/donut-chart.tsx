import * as React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';

export interface DonutChartSegment {
  value: number;
  color: string;
  label: string;
  [key: string]: unknown;
}

export interface DonutChartProps extends React.HTMLAttributes<HTMLDivElement> {
  data: DonutChartSegment[];
  totalValue?: number;
  size?: number;
  strokeWidth?: number;
  animationDuration?: number;
  animationDelayPerSegment?: number;
  highlightOnHover?: boolean;
  centerContent?: React.ReactNode;
  onSegmentHover?: (segment: DonutChartSegment | null) => void;
}

const DonutChart = React.forwardRef<HTMLDivElement, DonutChartProps>(
  (
    {
      data,
      totalValue: propTotalValue,
      size = 200,
      strokeWidth = 20,
      animationDuration = 0.85,
      animationDelayPerSegment = 0.06,
      highlightOnHover = true,
      centerContent,
      onSegmentHover,
      className,
      ...props
    },
    ref,
  ) => {
    const reduce = useReducedMotion();
    const [hoveredSegment, setHoveredSegment] = React.useState<DonutChartSegment | null>(null);

    const internalTotalValue = React.useMemo(
      () => propTotalValue ?? data.reduce((sum, segment) => sum + segment.value, 0),
      [data, propTotalValue],
    );

    const radius = size / 2 - strokeWidth / 2;
    const circumference = 2 * Math.PI * radius;
    let cumulativePercentage = 0;

    React.useEffect(() => {
      onSegmentHover?.(hoveredSegment);
    }, [hoveredSegment, onSegmentHover]);

    return (
      <div
        ref={ref}
        className={cn('relative flex items-center justify-center', className)}
        style={{ width: size, height: size }}
        onMouseLeave={() => {
          setHoveredSegment(null);
        }}
        {...props}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${String(size)} ${String(size)}`}
          className="overflow-visible -rotate-90"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="transparent"
            stroke="var(--color-border-default, rgba(128, 128, 128, 0.2))"
            strokeWidth={strokeWidth}
          />

          {data.map((segment, index) => {
            if (segment.value <= 0) return null;
            const percentage =
              internalTotalValue === 0 ? 0 : (segment.value / internalTotalValue) * 100;
            const dashLength = (percentage / 100) * circumference;
            const strokeDasharray = `${String(dashLength)} ${String(circumference)}`;
            const strokeDashoffset = (cumulativePercentage / 100) * circumference;
            const isActive = hoveredSegment?.label === segment.label;
            cumulativePercentage += percentage;

            return (
              <motion.circle
                key={segment.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="transparent"
                stroke={segment.color}
                strokeWidth={strokeWidth}
                strokeDasharray={strokeDasharray}
                strokeLinecap="round"
                initial={reduce ? false : { opacity: 0, strokeDashoffset: circumference }}
                animate={{ opacity: 1, strokeDashoffset: -strokeDashoffset }}
                transition={
                  reduce
                    ? { duration: 0 }
                    : {
                        opacity: { duration: 0.28, delay: index * animationDelayPerSegment },
                        strokeDashoffset: {
                          duration: animationDuration,
                          delay: index * animationDelayPerSegment,
                          ease: 'easeOut',
                        },
                      }
                }
                className={cn(
                  'origin-center transition-transform duration-200',
                  highlightOnHover && 'cursor-pointer',
                )}
                style={{
                  filter: isActive ? `drop-shadow(0px 0px 6px ${segment.color})` : 'none',
                  transform: isActive ? 'scale(1.03)' : 'scale(1)',
                  transition: 'filter 0.2s ease-out, transform 0.2s ease-out',
                }}
                onMouseEnter={() => {
                  if (highlightOnHover) setHoveredSegment(segment);
                }}
              />
            );
          })}
        </svg>

        {centerContent ? (
          <div
            className="pointer-events-none absolute flex flex-col items-center justify-center text-center"
            style={{
              width: Math.max(40, size - strokeWidth * 2.5),
              height: Math.max(40, size - strokeWidth * 2.5),
            }}
          >
            {centerContent}
          </div>
        ) : null}
      </div>
    );
  },
);

DonutChart.displayName = 'DonutChart';

export { DonutChart };
