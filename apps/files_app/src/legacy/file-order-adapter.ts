import { fileOrderStore } from '../features/file-order/controller';
export { connectFileOrder } from '../features/file-order/controller';
export function syncFileOrder(){fileOrderStore.getState().sync();}
export function canReorderFile(id:string){return fileOrderStore.getState().canDrag(id);}
