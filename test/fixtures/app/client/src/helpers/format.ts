/** Formatting helper. */
import type {Options} from 'types';

enum Mode {
    Short = 1,
}

export default function format(value: number, options?: Options): string {
    return Mode.Short + ':' + value;
}
