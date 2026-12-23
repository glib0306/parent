import type { AuthResponse, AuthUser, LoginRequest, MfaSetupResponse, OkResponse, RegisterRequest } from '@/interfaces';
import { apiGet, apiPost, refreshSession, sessionHint, tokenStore } from './api';

export const authService = {
  async login(body: LoginRequest): Promise<AuthResponse> {
    const res = await apiPost<AuthResponse>('/auth/login', body);
    tokenStore.set(res.accessToken);
    sessionHint.set();
    return res;
  },
  refresh: (): Promise<AuthResponse> => refreshSession(),
  /** True when a refresh cookie probably exists (see sessionHint). */
  mayHaveSession: (): boolean => sessionHint.has(),
  async logout(): Promise<void> {
    try {
      await apiPost<OkResponse>('/auth/logout');
    } finally {
      tokenStore.clear();
      sessionHint.clear();
    }
  },
  me: () => apiGet<AuthUser>('/auth/me'),
  register: (body: RegisterRequest) => apiPost<{ id: number; temporaryPassword?: string }>('/auth/register', body),
  forgotPassword: (email: string) => apiPost<OkResponse>('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => apiPost<OkResponse>('/auth/reset-password', { token, password }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiPost<OkResponse>('/auth/change-password', { currentPassword, newPassword }),
  mfaSetup: () => apiPost<MfaSetupResponse>('/auth/mfa/setup'),
  mfaEnable: (code: string) => apiPost<OkResponse>('/auth/mfa/enable', { code }),
  mfaDisable: (password: string) => apiPost<OkResponse>('/auth/mfa/disable', { password }),
};
