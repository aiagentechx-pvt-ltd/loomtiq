import { mayPublish } from '../domain';

describe('who may publish a recipe version', () => {
  it('#1496 TC2 is anyone but the person who wrote it', () => {
    expect(mayPublish({ authorId: 'author' }, 'colleague')).toBe(true);
    expect(mayPublish({ authorId: 'author' }, 'author')).toBe(false);
  });
});
