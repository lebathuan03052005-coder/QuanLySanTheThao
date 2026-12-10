import axios from 'axios';
import { useAuthStore } from '../stores/authStore';
import {
  confirmAction,
  describeAction,
  USER_CANCELLED_MESSAGE,
} from './confirmRequest';

/** Header nội bộ để đánh dấu request đã được xác nhận ở UI (không gửi lên server) */
const SKIP_CONFIRM_HEADER = 'X-Skip-Confirm';

/**
 * Instance Axios dùng chung toàn ứng dụng.
 * Tự động gắn Authorization header và xử lý 401 tập trung.
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3000/api',
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request Interceptor — Gắn JWT token vào mỗi request
api.interceptors.request.use(
  async (config) => {
    const token = useAuthStore.getState().token;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    const headers = config.headers as unknown as Record<string, unknown> | undefined;
    const alreadyConfirmed = headers?.[SKIP_CONFIRM_HEADER] === '1';
    if (headers) delete headers[SKIP_CONFIRM_HEADER];

    const request = alreadyConfirmed
      ? null
      : describeAction(config.method || 'get', config.url || '');
    if (request) {
      const accepted = await confirmAction(request);
      if (!accepted) {
        const cancelError = Object.assign(new Error(USER_CANCELLED_MESSAGE), {
          isUserCancelled: true,
          config,
          response: {
            status: 0,
            statusText: 'USER_CANCELLED',
            data: { message: USER_CANCELLED_MESSAGE },
            headers: {},
            config,
          },
        });
        return Promise.reject(cancelError);
      }
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor — Xử lý lỗi 401 tập trung & tự động thử lại 1 lần nếu kết nối mạng thoáng chốc gián đoạn
api.interceptors.response.use(
  (response) => {
    const method = (response.config?.method || '').toLowerCase();
    const url = response.config?.url || '';
    if (
      ['post', 'put', 'patch', 'delete'].includes(method) &&
      !url.includes('/notifications') &&
      !url.includes('/auth') &&
      useAuthStore.getState().token
    ) {
      window.dispatchEvent(new CustomEvent('sportlink:refresh-notifications'));
    }
    return response;
  },
  async (error) => {
    const config = error.config;
    if (config && !error.response && !config._retried) {
      config._retried = true;
      await new Promise((resolve) => setTimeout(resolve, 600));
      return api(config);
    }

    const isLoginRequest =
      error.config?.url?.includes('/auth/login') ||
      error.config?.url?.includes('/auth/google');

    // Chỉ logout và reload nếu KHÔNG PHẢI là request đăng nhập
    // (Tránh reload trang khi người dùng nhập sai mật khẩu để thông báo lỗi màu đỏ được giữ nguyên trên giao diện)
    if (error.response?.status === 401 && !isLoginRequest) {
      useAuthStore.getState().logout();
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
