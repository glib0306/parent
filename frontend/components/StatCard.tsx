import React from 'react';
import NextLink from 'next/link';
import { Avatar, Box, Card, CardActionArea, CardContent, Skeleton, Typography } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';

type Color = 'primary' | 'secondary' | 'success' | 'warning' | 'error' | 'info';

interface Props {
  label: string;
  value: React.ReactNode;
  icon?: React.ReactNode;
  hint?: React.ReactNode;
  color?: Color;
  href?: string;
  loading?: boolean;
}

export default function StatCard({ label, value, icon, hint, color = 'primary', href, loading }: Props) {
  const theme = useTheme();
  const main = theme.palette[color].main;
  const content = (
    <CardContent sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
      {icon && (
        <Avatar variant="rounded" sx={{ bgcolor: alpha(main, 0.12), color: main, width: 48, height: 48 }} aria-hidden>
          {icon}
        </Avatar>
      )}
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary" noWrap>
          {label}
        </Typography>
        <Typography variant="h5" component="p" sx={{ lineHeight: 1.3 }}>
          {loading ? <Skeleton width={60} /> : value}
        </Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary" component="div">
            {hint}
          </Typography>
        )}
      </Box>
    </CardContent>
  );
  return (
    <Card sx={{ height: '100%' }}>
      {href ? (
        <NextLink href={href} passHref>
          <CardActionArea component="a" sx={{ height: '100%' }}>
            {content}
          </CardActionArea>
        </NextLink>
      ) : (
        content
      )}
    </Card>
  );
}
