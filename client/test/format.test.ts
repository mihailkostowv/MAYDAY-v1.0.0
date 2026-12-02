import { describe, expect, it } from 'vitest';
import { compassPoint, formatCoordinates, formatEventDate, formatFatalities } from '../src/lib/format';

describe('format', () => {
  it('formats dates by precision', () => {
    expect(formatEventDate('1966-06-03', 'day')).toBe('3 Jun 1966');
    expect(formatEventDate('1944-08-01', 'month')).toBe('August 1944');
    expect(formatEventDate('1943-01-01', 'year')).toBe('1943');
  });

  it('describes fatalities', () => {
    expect(formatFatalities(null)).toBe('Not reported');
    expect(formatFatalities(0)).toBe('No fatalities');
    expect(formatFatalities(1)).toBe('1 fatality');
    expect(formatFatalities(1500)).toBe('1,500 fatalities');
  });

  it('formats coordinates with hemispheres', () => {
    expect(formatCoordinates(-0.25, 51.765)).toBe('51.7650° N, 0.2500° W');
  });

  it('maps degrees to compass points', () => {
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(44)).toBe('NE');
    expect(compassPoint(359)).toBe('N');
    expect(compassPoint(-90)).toBe('W');
  });
});
