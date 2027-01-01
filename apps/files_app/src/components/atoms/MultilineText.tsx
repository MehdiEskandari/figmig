import { Fragment } from 'react';
export function MultilineText({ value }: { value: string }) {
  return value.split('\n').map((line, index) => <Fragment key={index}>{index > 0 && <br />}{line}</Fragment>);
}
