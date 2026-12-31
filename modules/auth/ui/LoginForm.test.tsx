import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { axiosInstance } from '@/libs/axios';
import { LoginForm } from './LoginForm';

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(axiosInstance, 'get').mockRejectedValue(new Error('anonymous'));
});

it('leads to the other site and back to the page, and says why it did not work', () => {
  render(<LoginForm nextPath="/sites?a=1" ssoHost="id.example.com" ssoFailure="ROLE" />);
  expect(screen.getByRole('link', { name: 'Continue with id.example.com' })).toHaveAttribute('href', '/system/api/auth/sso?next=%2Fsites%3Fa%3D1');
  expect(screen.getByText(/Your role there may not use the panel/)).toBeInTheDocument();
});

it('never asks for a password, also when nothing is set up', () => {
  const { container } = render(<LoginForm nextPath="/" ssoHost={null} />);
  expect(container.querySelector('input')).toBeNull();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.getByText(/is not set up/)).toBeInTheDocument();
});
