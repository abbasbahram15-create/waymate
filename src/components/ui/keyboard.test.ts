import { indexAfterMove, isSpaceKey, listMoveForKey, valueAfterMove, valueMoveForKey } from './keyboard';

describe('isSpaceKey', () => {
  it('knows both names browsers use for the space bar', () => {
    expect(isSpaceKey(' ')).toBe(true);
    expect(isSpaceKey('Spacebar')).toBe(true);
    expect(isSpaceKey('Enter')).toBe(false);
  });
});

describe('listMoveForKey', () => {
  it('moves through a horizontal group the way the screen reads', () => {
    expect(listMoveForKey('ArrowRight', false, 'horizontal')).toBe('next');
    expect(listMoveForKey('ArrowLeft', false, 'horizontal')).toBe('previous');
    // Right to left: the next option sits to the left.
    expect(listMoveForKey('ArrowLeft', true, 'horizontal')).toBe('next');
    expect(listMoveForKey('ArrowRight', true, 'horizontal')).toBe('previous');
    expect(listMoveForKey('ArrowDown', false, 'horizontal')).toBeNull();
  });

  it('uses up and down in a vertical group, in any direction', () => {
    expect(listMoveForKey('ArrowDown', true, 'vertical')).toBe('next');
    expect(listMoveForKey('ArrowUp', true, 'vertical')).toBe('previous');
    expect(listMoveForKey('ArrowLeft', false, 'vertical')).toBeNull();
  });

  it('takes every arrow in a group laid out both ways (radio buttons)', () => {
    expect(listMoveForKey('ArrowDown', false, 'both')).toBe('next');
    expect(listMoveForKey('ArrowRight', false, 'both')).toBe('next');
    expect(listMoveForKey('ArrowLeft', true, 'both')).toBe('next');
    expect(listMoveForKey('ArrowUp', true, 'both')).toBe('previous');
  });

  it('jumps to the ends with Home and End, and ignores other keys', () => {
    expect(listMoveForKey('Home', false, 'horizontal')).toBe('first');
    expect(listMoveForKey('End', true, 'vertical')).toBe('last');
    expect(listMoveForKey('a', false, 'both')).toBeNull();
    expect(listMoveForKey(' ', false, 'both')).toBeNull();
  });
});

describe('indexAfterMove', () => {
  it('wraps around at both ends', () => {
    expect(indexAfterMove('next', 0, 3)).toBe(1);
    expect(indexAfterMove('next', 2, 3)).toBe(0);
    expect(indexAfterMove('previous', 0, 3)).toBe(2);
    expect(indexAfterMove('first', 2, 3)).toBe(0);
    expect(indexAfterMove('last', 0, 3)).toBe(2);
  });

  it('has nowhere to go in an empty group', () => {
    expect(indexAfterMove('next', 0, 0)).toBe(-1);
  });
});

describe('valueMoveForKey', () => {
  it('raises with up and lowers with down', () => {
    expect(valueMoveForKey('ArrowUp', false)).toBe('increase');
    expect(valueMoveForKey('ArrowDown', true)).toBe('decrease');
    expect(valueMoveForKey('PageUp', false)).toBe('increase');
    expect(valueMoveForKey('PageDown', false)).toBe('decrease');
  });

  it('follows the mirrored layout with left and right', () => {
    expect(valueMoveForKey('ArrowRight', false)).toBe('increase');
    expect(valueMoveForKey('ArrowLeft', false)).toBe('decrease');
    expect(valueMoveForKey('ArrowLeft', true)).toBe('increase');
    expect(valueMoveForKey('ArrowRight', true)).toBe('decrease');
  });

  it('jumps to the limits with Home and End, and ignores other keys', () => {
    expect(valueMoveForKey('Home', false)).toBe('min');
    expect(valueMoveForKey('End', true)).toBe('max');
    expect(valueMoveForKey('Enter', false)).toBeNull();
  });
});

describe('valueAfterMove', () => {
  it('steps and stays within the limits', () => {
    expect(valueAfterMove('increase', 2, 1, 4)).toBe(3);
    expect(valueAfterMove('increase', 4, 1, 4)).toBe(4);
    expect(valueAfterMove('decrease', 1, 1, 4)).toBe(1);
    expect(valueAfterMove('min', 3, 1, 4)).toBe(1);
    expect(valueAfterMove('max', 3, 1, 4)).toBe(4);
  });
});
