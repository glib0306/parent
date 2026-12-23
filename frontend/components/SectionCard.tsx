import React from 'react';
import { Card, CardContent, CardHeader, Divider } from '@mui/material';

interface Props {
  title: React.ReactNode;
  subheader?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  noPadding?: boolean;
}

/** Titled card used to group dashboard / detail content. */
export default function SectionCard({ title, subheader, action, children, noPadding }: Props) {
  return (
    <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardHeader
        title={title}
        subheader={subheader}
        action={action}
        titleTypographyProps={{ variant: 'h6', component: 'h2' }}
        subheaderTypographyProps={{ variant: 'body2' }}
        sx={{ pb: 1.5, '& .MuiCardHeader-action': { alignSelf: 'center', m: 0 } }}
      />
      <Divider />
      {noPadding ? children : <CardContent sx={{ flexGrow: 1 }}>{children}</CardContent>}
    </Card>
  );
}
