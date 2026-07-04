import { describe, expect, it } from 'vitest';
import { Logger, SilentLogger } from './Logger';

describe('Logger', () => {
  it('constructs without throwing and exposes the ILogger surface', () => {
    const logger = new Logger();
    expect(() => {
      logger.setLevel('silent');
      logger.trace('x');
      logger.debug('x');
      logger.info('x');
      logger.warn('x');
      logger.error('x');
    }).not.toThrow();
  });
});

describe('SilentLogger', () => {
  it('does nothing and does not throw', () => {
    const logger = new SilentLogger();
    expect(() => {
      logger.trace('x');
      logger.debug('x');
      logger.info('x');
      logger.warn('x');
      logger.error('x');
    }).not.toThrow();
  });
});
