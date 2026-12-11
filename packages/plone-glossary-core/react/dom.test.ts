import { activeElement, documentBody } from './dom';

// In a browser, an image or an iframe named `body` or `activeElement` in
// inserted HTML shadows the document's property of that name. jsdom has no
// such names, an own property of the document stands in for the image.
function shadow(name: 'body' | 'activeElement'): HTMLImageElement {
  const image = document.createElement('img');
  document.body.append(image);
  Object.defineProperty(document, name, { value: image, configurable: true });
  onTestFinished(() => {
    Reflect.deleteProperty(document, name);
    image.remove();
  });
  return image;
}

function focusedButton(): HTMLButtonElement {
  const button = document.createElement('button');
  document.body.append(button);
  onTestFinished(() => button.remove());
  button.focus();
  return button;
}

describe('documentBody', () => {
  it('is the body of the document', () => {
    expect(documentBody()).toBe(document.body);
  });

  it('is the body when an element shadows document.body', () => {
    const body = document.body;
    const image = shadow('body');
    expect(document.body).toBe(image);
    expect(documentBody()).toBe(body);
  });
});

describe('activeElement', () => {
  it('is the focused element of the document', () => {
    const button = focusedButton();
    expect(activeElement()).toBe(button);
  });

  it('is the focused element when an element shadows document.activeElement', () => {
    const button = focusedButton();
    const image = shadow('activeElement');
    expect(document.activeElement).toBe(image);
    expect(activeElement()).toBe(button);
  });
});
