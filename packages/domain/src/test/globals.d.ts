// The domain is compiled without DOM or Node typings on purpose (it must run
// in the browser, in the Worker and in Node). Tests need this one global.
declare function structuredClone<T>(value: T): T;
