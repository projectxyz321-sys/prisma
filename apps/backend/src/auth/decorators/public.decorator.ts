export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => (target: any, key?: string, descriptor?: any) => {
  if (descriptor) {
    Reflect.defineMetadata(IS_PUBLIC_KEY, true, descriptor.value);
  } else if (key) {
    Reflect.defineMetadata(IS_PUBLIC_KEY, true, target, key);
  } else {
    Reflect.defineMetadata(IS_PUBLIC_KEY, true, target);
  }
};
