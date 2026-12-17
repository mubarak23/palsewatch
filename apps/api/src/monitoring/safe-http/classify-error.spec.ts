import { CheckErrorType } from '@pulsewatch/shared';
import { classifyError } from './client';
import { BlockedTargetError, TargetResolutionError } from './guard';

const withCode = (code: string, wrapped = false) =>
  wrapped
    ? Object.assign(new Error('fetch failed'), {
        code: 'UND_ERR_SOCKET',
        cause: { code, message: code },
      })
    : Object.assign(new Error(code), { code });

describe('classifyError', () => {
  it.each([
    ['ENOTFOUND', CheckErrorType.DNS],
    ['EAI_AGAIN', CheckErrorType.DNS],
    ['ERR_TLS_CERT_ALTNAME_INVALID', CheckErrorType.TLS],
    ['CERT_HAS_EXPIRED', CheckErrorType.TLS],
    ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', CheckErrorType.TLS],
    ['DEPTH_ZERO_SELF_SIGNED_CERT', CheckErrorType.TLS],
    ['SELF_SIGNED_CERT_IN_CHAIN', CheckErrorType.TLS],
    ['ERR_SSL_WRONG_VERSION_NUMBER', CheckErrorType.TLS],
    ['ECONNREFUSED', CheckErrorType.CONNECTION],
    ['ECONNRESET', CheckErrorType.CONNECTION],
    ['EHOSTUNREACH', CheckErrorType.CONNECTION],
    ['UND_ERR_SOCKET', CheckErrorType.CONNECTION],
    ['UND_ERR_CONNECT_TIMEOUT', CheckErrorType.TIMEOUT],
    ['UND_ERR_HEADERS_TIMEOUT', CheckErrorType.TIMEOUT],
    ['UND_ERR_BODY_TIMEOUT', CheckErrorType.TIMEOUT],
    ['SOMETHING_ELSE', CheckErrorType.UNKNOWN],
  ])('%s → %s', (code, expected) => {
    expect(classifyError(withCode(code))[0]).toBe(expected);
  });

  it('looks through undici socket errors to the cause', () => {
    expect(classifyError(withCode('ECONNREFUSED', true))[0]).toBe(CheckErrorType.CONNECTION);
    expect(classifyError(withCode('CERT_HAS_EXPIRED', true))[0]).toBe(CheckErrorType.TLS);
  });

  it('maps abort/timeout errors by name', () => {
    expect(classifyError(Object.assign(new Error('x'), { name: 'TimeoutError' }))[0]).toBe(
      CheckErrorType.TIMEOUT,
    );
    expect(classifyError(Object.assign(new Error('x'), { name: 'AbortError' }))[0]).toBe(
      CheckErrorType.TIMEOUT,
    );
  });

  it('maps guard errors', () => {
    expect(classifyError(new BlockedTargetError('loopback'))).toEqual([
      CheckErrorType.BLOCKED_TARGET,
      'Target address is not allowed',
    ]);
    expect(classifyError(new TargetResolutionError('x.test', 'ENOTFOUND'))[0]).toBe(
      CheckErrorType.DNS,
    );
  });
});
