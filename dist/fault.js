export class Fault extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
export function errorText(error) {
    return error instanceof Error ? error.message : 'Unknown error';
}
