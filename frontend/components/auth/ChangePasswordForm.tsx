import React from 'react';
import { useForm } from 'react-hook-form';
import { Box, Stack, TextField } from '@mui/material';
import LoadingButton from '@/components/LoadingButton';
import { useToast } from '@/contexts/ToastContext';
import { authService } from '@/services/auth';
import { toApiError } from '@/services/api';
import { applyApiErrors, fieldState, muiField } from '@/utils/forms';
import { PASSWORD_RULE_TEXT, validatePassword } from '@/utils/validation';

interface FormValues {
  currentPassword: string;
  newPassword: string;
  confirm: string;
}

/** POST /auth/change-password form, shared by /profile and the forced /change-password screen. */
export default function ChangePasswordForm({
  onChanged,
  submitLabel = 'Update password',
  currentLabel = 'Current password',
}: {
  onChanged?: () => void | Promise<void>;
  submitLabel?: string;
  currentLabel?: string;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    getValues,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });

  const onSubmit = async (v: FormValues) => {
    if (v.newPassword === v.currentPassword) {
      setError('newPassword', { type: 'same', message: 'Choose a password different from the current one.' });
      return;
    }
    try {
      await authService.changePassword(v.currentPassword, v.newPassword);
      toast.success('Password changed.');
      reset();
      if (onChanged) await onChanged();
    } catch (e) {
      const err = toApiError(e);
      if (!applyApiErrors<FormValues>(err, setError, ['currentPassword', 'newPassword'])) toast.error(err);
    }
  };

  return (
    <Box component="form" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Stack spacing={2} sx={{ maxWidth: 420 }}>
        <TextField
          label={currentLabel}
          type="password"
          autoComplete="current-password"
          required
          {...muiField(register, 'currentPassword', { required: `${currentLabel} is required.` })}
          {...fieldState(errors.currentPassword)}
        />
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          required
          {...muiField(register, 'newPassword', { validate: validatePassword })}
          {...fieldState(errors.newPassword, PASSWORD_RULE_TEXT)}
        />
        <TextField
          label="Confirm new password"
          type="password"
          autoComplete="new-password"
          required
          {...muiField(register, 'confirm', {
            validate: (val) => val === getValues('newPassword') || 'Passwords do not match.',
          })}
          {...fieldState(errors.confirm)}
        />
        <Box>
          <LoadingButton type="submit" variant="contained" loading={isSubmitting}>
            {submitLabel}
          </LoadingButton>
        </Box>
      </Stack>
    </Box>
  );
}
