import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import { getEnv } from '../config/env';

export function createLoggerModule() {
  return PinoLoggerModule.forRootAsync({
    useFactory: () => {
      const env = getEnv();
      return {
        pinoHttp: {
          level: env.LOG_LEVEL,
          transport:
            env.NODE_ENV === 'development'
              ? {
                  target: 'pino-pretty',
                  options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' },
                }
              : undefined,
          redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
          autoLogging: { ignore: (req) => req.url === '/api/health' },
        },
      };
    },
  });
}
