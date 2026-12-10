/** View depending on a non-bundled library. */
import moment from 'moment';

export default class UsesLib {
    now() {
        return moment();
    }
}
