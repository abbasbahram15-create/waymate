import { fireEvent, render, screen } from '@testing-library/react-native';

import { CodeInput } from './code-input';

describe('CodeInput', () => {
  it('completes when Extended Arabic-Indic digits are pasted', async () => {
    const onComplete = jest.fn();
    const onChange = jest.fn();
    await render(<CodeInput value="" onChange={onChange} onComplete={onComplete} />);
    await fireEvent.changeText(screen.getByTestId('code-input'), '۱۲۳۴۵۶');
    expect(onChange).toHaveBeenLastCalledWith('123456');
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('accepts Arabic-Indic digits, dashes and spaces, and cuts extra digits', async () => {
    const onComplete = jest.fn();
    await render(<CodeInput value="" onChange={jest.fn()} onComplete={onComplete} />);
    await fireEvent.changeText(screen.getByTestId('code-input'), '١٢٣ - ٤٥٦٧٨');
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('does not complete early', async () => {
    const onComplete = jest.fn();
    const onChange = jest.fn();
    await render(<CodeInput value="" onChange={onChange} onComplete={onComplete} />);
    await fireEvent.changeText(screen.getByTestId('code-input'), '12a3');
    expect(onChange).toHaveBeenLastCalledWith('123');
    expect(onComplete).not.toHaveBeenCalled();
  });
});
