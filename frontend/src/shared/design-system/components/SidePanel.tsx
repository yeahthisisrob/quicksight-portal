/**
 * SidePanel - one row of a list, opened beside it: a panel from the right
 * with what it is at the top and a way out. The list stays where it was
 * underneath, so closing the panel is going back.
 */
import { Close } from '@mui/icons-material';
import { Box, Drawer, IconButton, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

const WIDTHS = {
  medium: { xs: '100vw', md: 'min(640px, 92vw)' },
  wide: { xs: '100vw', md: 'min(1100px, 92vw)' },
};

interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** A line under the title: where the thing lives. */
  subtitle?: ReactNode;
  /** Wide for a comparison across several places; medium for one thing's details. */
  width?: keyof typeof WIDTHS;
  children: ReactNode;
  testId?: string;
}

export function SidePanel({
  open,
  onClose,
  title,
  subtitle,
  width = 'medium',
  children,
  testId,
}: SidePanelProps) {
  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: WIDTHS[width], p: 2.5 } } }}
    >
      <Stack spacing={2} data-testid={testId}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h3" sx={{ overflowWrap: 'anywhere' }}>
              {title}
            </Typography>
            {subtitle && (
              <Typography variant="body2" color="text.secondary">
                {subtitle}
              </Typography>
            )}
          </Box>
          <IconButton onClick={onClose} aria-label="Close">
            <Close />
          </IconButton>
        </Stack>
        {children}
      </Stack>
    </Drawer>
  );
}
