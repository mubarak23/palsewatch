import { type CreateMonitorInput, type MonitorDto, MonitorStatus } from '@pulsewatch/shared';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { vi } from 'vitest';
import { server } from '@/mocks/node';
import { resetNavigation, routerMock } from '@/test/next-navigation';
import { renderWithProviders } from '@/test/render';
import { BLOCKED_URL_MESSAGE, MonitorForm } from './monitor-form';
import { EMPTY_MONITOR_FORM, toMonitorPayload } from './monitor-form-schema';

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
      requestBody: null,
    });
    expect(screen.queryByLabelText('Request body')).not.toBeInTheDocument();
  });
});

describe('POST monitors', () => {
  const postMonitor: MonitorDto = {
    id: 'm-post',
    name: 'Webhook intake',
    url: 'https://hooks.example.com/ping',
    method: 'POST',
    intervalSeconds: 60,
    timeoutMs: 10000,
    expectedStatus: 200,
    expectedBodyContains: null,
    requestBody: '{"ping":true}',
    headers: {},
    alertsEnabled: true,
    showOnStatusPage: true,
    status: MonitorStatus.UP,
    responseTimeMs: 120,
    httpStatus: 200,
    uptimePercentage: 100,
    lastCheckedAt: null,
    sslExpiresAt: null,
    openIncidentId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  it('offers POST as a method', async () => {
    renderWithProviders(<MonitorForm />);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Method' }), { key: 'Enter' });
    expect(await screen.findByRole('option', { name: 'POST' })).toBeInTheDocument();
  });

  it('shows and submits the request body of a POST monitor', async () => {
    let body: Partial<CreateMonitorInput> | undefined;
    server.use(
      http.patch('*/api/monitors/m-post', async ({ request }) => {
        body = (await request.json()) as Partial<CreateMonitorInput>;
        return HttpResponse.json({ ...postMonitor, ...body });
      }),
    );
    resetNavigation('/monitors/m-post/edit');
    renderWithProviders(<MonitorForm monitor={postMonitor} />);

    const field = screen.getByLabelText('Request body');
    expect(field).toHaveValue('{"ping":true}');
    fireEvent.change(field, { target: { value: '{"ping":false}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/monitors/m-post'));
    expect(body).toMatchObject({ method: 'POST', requestBody: '{"ping":false}' });
  });

  it('rejects a body over the limit', async () => {
    renderWithProviders(<MonitorForm monitor={postMonitor} />);
    fireEvent.change(screen.getByLabelText('Request body'), {
      target: { value: 'x'.repeat(10_001) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText('Request body must be at most 10,000 characters'),
    ).toBeInTheDocument();
  });

  it('only POST payloads carry the body; an empty body is null', () => {
    const values = {
      ...EMPTY_MONITOR_FORM,
      name: 'x',
      url: 'https://x.example.com',
      requestBody: 'b',
    };
    expect(toMonitorPayload({ ...values, method: 'POST' }).requestBody).toBe('b');
    expect(toMonitorPayload({ ...values, method: 'GET' }).requestBody).toBeNull();
    expect(toMonitorPayload({ ...values, method: 'HEAD' }).requestBody).toBeNull();
    expect(toMonitorPayload({ ...values, method: 'POST', requestBody: '' }).requestBody).toBeNull();
  });
});
