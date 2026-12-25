import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup);

afterEach(() => history.replaceState(null, '', '/'));

// jsdom has no dialogs. This is enough for tests; the browser tests use real ones.
HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '');
};
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open');
};

// jsdom cannot show pictures, so any address will do.
URL.createObjectURL = () => 'blob:test';
URL.revokeObjectURL = () => {};

// As wide as a usual window on a computer, so that the header shows all its buttons.
window.innerWidth = 1280;
