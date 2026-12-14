import type { CreateMonitorInput } from '@pulsewatch/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { server } from '@/mocks/node';
import { resetNavigation, routerMock } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { BLOCKED_URL_MESSAGE, MonitorForm } from './monitor-form';

vi.mock('next/navigation', () => import('@/test/next-navigation'));

beforeEach(() => resetNavigation('/monitors/new'));

const setValue = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Create monitor' }));

describe('MonitorForm', () => {
  it('shows required errors', async () => {
    renderWithProviders(<MonitorForm />);
    submit();
    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid URL')).toBeInTheDocument();
  });

  it('rejects invalid and non-http URLs', async () => {
    renderWithProviders(<MonitorForm />);
    setValue('Name', 'API');
    setValue('URL', 'not a url');
    submit();
    expect(await screen.findByText('Enter a valid URL')).toBeInTheDocument();

    setValue('URL', 'ftp://files.example.com');
    submit();
    expect(await screen.findByText('URL must start with http:// or https://')).toBeInTheDocument();
  });

  it('validates the timeout range', async () => {
    renderWithProviders(<MonitorForm />);
    setValue('Timeout (seconds)', '45');
    submit();
    expect(await screen.findByText('Timeout must be between 1 and 30 seconds')).toBeInTheDocument();
  });

  it('maps a 422 (blocked target) to the url field', async () => {
    renderWithProviders(<MonitorForm />);
    setValue('Name', 'Local');
    setValue('URL', 'http://127.0.0.1/health');
    submit();
    expect(await screen.findByText(BLOCKED_URL_MESSAGE)).toBeInTheDocument();
    expect(screen.getByLabelText('URL')).toHaveAttribute('aria-invalid', 'true');
    expect(routerMock.push).not.toHaveBeenCalled();
  });

  it('submits with the timeout converted to ms and navigates to the monitor', async () => {
    let body: CreateMonitorInput | undefined;
    server.use(
      http.post('*/api/monitors', async ({ request }) => {
        body = (await request.json()) as CreateMonitorInput;
        return HttpResponse.json({ id: 'new-id', name: body.name }, { status: 201 });
      }),
    );

    renderWithProviders(<MonitorForm />);
    setValue('Name', 'Checkout API');
    setValue('URL', 'https://checkout.example.com/health');
    setValue('Timeout (seconds)', '15');
    submit();

    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/monitors/new-id'));
    expect(body).toMatchObject({
      name: 'Checkout API',
      url: 'https://checkout.example.com/health',
      method: 'GET',
      intervalSeconds: 60,
      timeoutMs: 15000,
      expectedStatus: 200,
      expectedBodyContains: null,
      headers: {},
      alertsEnabled: true,
    });
  });
});
