/**
 * FunnelStrip - a line of steps, each holding the next, as tiles that
 * narrow: how many get this far, what share of the first step that is, and
 * a bar as wide as that share. A step clicked is a filter: this far or
 * further. The first step is everything, so clicking it (or the picked
 * step again) lets the filter go.
 */
import { Box, ButtonBase, Typography } from '@mui/material';
import type { ReactNode } from 'react';

import { pal } from '../createAppTheme';

export interface FunnelStep<T extends string | number> {
  value: T;
  label: string;
  count: number;
  /** A line under the count: something true of what got this far. */
  hint?: ReactNode;
}

interface FunnelStripProps<T extends string | number> {
  steps: readonly FunnelStep<T>[];
  /** The step picked; the first when absent. */
  value?: T;
  onChange: (value: T | undefined) => void;
  ariaLabel: string;
}

const FULL = 100;
const BAR_HEIGHT = 4;
const MIN_BAR = 1;
const PASSED_OPACITY = 0.55;

export function FunnelStrip<T extends string | number>({
  steps,
  value,
  onChange,
  ariaLabel,
}: FunnelStripProps<T>) {
  const first = steps[0];
  const whole = first?.count ?? 0;
  const pickedAt = Math.max(
    0,
    steps.findIndex((step) => step.value === value)
  );
  return (
    <Box
      role="group"
      aria-label={ariaLabel}
      sx={(theme) => ({
        display: 'grid',
        gridTemplateColumns: {
          xs: 'repeat(2, minmax(0, 1fr))',
          md: `repeat(${steps.length}, minmax(0, 1fr))`,
        },
        border: `1px solid ${pal(theme).line.divider}`,
        borderRadius: `${theme.shape.borderRadius}px`,
        bgcolor: 'background.paper',
        overflow: 'hidden',
      })}
    >
      {steps.map((step, index) => {
        const picked = index === pickedAt && index > 0;
        const part = whole === 0 ? 0 : (step.count / whole) * FULL;
        return (
          <ButtonBase
            key={step.value}
            aria-pressed={picked}
            onClick={() => onChange(index === 0 || picked ? undefined : step.value)}
            sx={(theme) => ({
              display: 'block',
              textAlign: 'left',
              px: 2,
              py: 1.5,
              minWidth: 0,
              borderLeft: index === 0 ? 'none' : `1px solid ${pal(theme).line.divider}`,
              // What the picked step leaves behind is still shown, set back.
              opacity: index < pickedAt ? PASSED_OPACITY : 1,
              boxShadow: picked ? `inset 0 -3px 0 ${theme.palette.primary.main}` : 'none',
              bgcolor: picked ? pal(theme).surface.container : 'transparent',
              '&:hover': { bgcolor: pal(theme).surface.container },
            })}
          >
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }} noWrap>
              {step.label}
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
              <Typography variant="h3" component="span" sx={{ fontWeight: 700 }}>
                {step.count.toLocaleString()}
              </Typography>
              {index > 0 && whole > 0 && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {part < 1 && step.count > 0 ? '<1' : Math.round(part)}%
                </Typography>
              )}
            </Box>
            <Box
              sx={(theme) => ({
                mt: 0.75,
                height: BAR_HEIGHT,
                borderRadius: 1,
                bgcolor: pal(theme).line.divider,
              })}
            >
              <Box
                sx={{
                  height: '100%',
                  borderRadius: 1,
                  bgcolor: 'primary.main',
                  width: `${step.count > 0 ? Math.max(part, MIN_BAR) : 0}%`,
                }}
              />
            </Box>
            {step.hint && (
              <Typography
                variant="caption"
                sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}
                noWrap
              >
                {step.hint}
              </Typography>
            )}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
