/**
 * CommandBlock - commands someone runs elsewhere, shown as they are typed,
 * with one button that copies them all. Used where the portal cannot do a
 * thing itself and says exactly what to run instead (a Lake Formation grant
 * a data lake admin makes, for one).
 */
import { ContentCopy } from '@mui/icons-material';
import { Box, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { useSnackbar } from 'notistack';

export function CommandBlock({
  label,
  lines,
  copyLabel,
}: {
  label: string;
  lines: string[];
  copyLabel: string;
}) {
  const { enqueueSnackbar } = useSnackbar();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      enqueueSnackbar('Copied', { variant: 'success' });
    } catch {
      enqueueSnackbar('Could not copy; select the text instead', { variant: 'warning' });
    }
  };
  return (
    <Stack spacing={0.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="caption" sx={{ color: 'text.secondary', flex: 1 }}>
          {label}
        </Typography>
        <Tooltip title={copyLabel}>
          <IconButton size="small" aria-label={copyLabel} onClick={copy}>
            <ContentCopy fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
      <Box
        component="pre"
        sx={(theme) => ({
          m: 0,
          px: 1.5,
          py: 1,
          borderRadius: 1,
          backgroundColor: theme.palette.action.hover,
          fontFamily: 'monospace',
          fontSize: theme.typography.body2.fontSize,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
        })}
      >
        {lines.join('\n')}
      </Box>
    </Stack>
  );
}
