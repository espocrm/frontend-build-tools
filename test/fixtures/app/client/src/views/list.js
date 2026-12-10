/** List view. */
import Base from 'views/base';
import ListItem from './list-item';
import format from 'helpers/format';

function observe(value, context) {
    return value;
}

export default class List extends Base {
    itemClass = ListItem;

    @observe
    render() {
        return format(this.data?.count ?? 0);
    }
}
