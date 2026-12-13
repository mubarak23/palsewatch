import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { toErrorBody } from './http-exception.filter';

describe('toErrorBody', () => {
  it('maps validation errors with details', () => {
    const ex = new BadRequestException({
      message: 'Validation failed',
      details: [{ field: 'url', message: 'url must be a valid http(s) URL' }],
    });
    expect(toErrorBody(ex)).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Validation failed',
      details: [{ field: 'url', message: 'url must be a valid http(s) URL' }],
    });
  });

  it('maps simple HTTP exceptions', () => {
    expect(toErrorBody(new NotFoundException('Monitor not found'))).toEqual({
      statusCode: 404,
      error: 'Not Found',
      message: 'Monitor not found',
    });
    expect(toErrorBody(new ConflictException()).statusCode).toBe(409);
  });

  it('hides internals of unknown errors', () => {
    expect(toErrorBody(new Error('db password is hunter2'))).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    });
  });
});
