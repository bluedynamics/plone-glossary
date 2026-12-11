import { mayShow } from './session';

describe('mayShow', () => {
  it('shows terms to the session they were requested for', () => {
    expect(mayShow('admin', 'admin')).toBe(true);
    expect(mayShow(undefined, undefined)).toBe(true);
  });

  it('shows terms of a reader who was not logged in to everyone', () => {
    expect(mayShow(undefined, 'admin')).toBe(true);
  });

  it('never shows terms of a logged-in user to another session', () => {
    expect(mayShow('admin', undefined)).toBe(false);
    expect(mayShow('admin', 'editor')).toBe(false);
  });
});
