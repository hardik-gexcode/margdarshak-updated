// The same SQL and transaction boundaries are used on local SQLite and remote libSQL.
const {AsyncLocalStorage}=require('node:async_hooks');
const adapters=new WeakMap();
function storage(source) {
  if(!source || source.isStore) return source;
  if(adapters.has(source)) return adapters.get(source);
  const remote=typeof source.execute==='function';
  const context=new AsyncLocalStorage();
  const setup=[];
  let loading,queue=Promise.resolve();
  function ready(){
    if(!remote || !setup.length) return;
    if(!loading) loading=(async()=>{
      const tx=await source.transaction('write');
      try {
        for(const step of setup) {
          if(typeof step==='string') await tx.executeMultiple(step);
          else {
            const {table,columns}=step;
            const existing=(await tx.execute('PRAGMA table_info('+table+')')).rows;
            for(const [name,type] of Object.entries(columns)) {
              if(!existing.some(c=>c.name===name)) await tx.execute('ALTER TABLE '+table+' ADD COLUMN '+name+' '+type);
            }
          }
        }
        await tx.commit();
        setup.length=0;
      } finally {tx.close();}
    })().finally(()=>{loading=null;});
    return loading;
  }
  function run(fn) {
    const current=context.getStore();
    if(current) return fn(current);
    if(remote) return Promise.resolve(ready()).then(()=>fn(source));
    // Keep unrelated local requests outside an open transaction, including at await boundaries.
    const result=queue.then(()=>fn(source));
    queue=result.catch(()=>{});
    return result;
  }
  const db={
    isStore:true,remote,ready,
    exec(sql){
      if(!remote)return source.exec(sql);
      // Send adjacent setup scripts in one network call without moving
      // statements across column migrations or changing transaction order.
      const i=setup.length-1;
      if(typeof setup[i]==='string')setup[i]+='\n;\n'+sql;
      else setup.push(sql);
    },
    migrate(table,columns) {
      if(remote) return setup.push({table,columns});
      source.transaction(()=>{
        const existing=source.pragma('table_info('+table+')');
        for(const [name,type] of Object.entries(columns))
          if(!existing.some(c=>c.name===name))source.exec('ALTER TABLE '+table+' ADD COLUMN '+name+' '+type);
      }).immediate();
    },
    prepare(sql) {
      const stmt=remote ? null : source.prepare(sql);
      const method=op=>(...args)=>run(async target=>{
        if(!remote) return stmt[op](...args);
        const result=await target.execute({sql,args});
        if(op==='run')return {changes:result.rowsAffected};
        return op==='get'?result.rows[0]:result.rows;
      });
      return {get:method('get'),all:method('all'),run:method('run')};
    },
    transaction(fn) {
      return {immediate:(...args)=>run(async target=>{
        const tx=remote?await target.transaction('write'):target;
        if(!remote) tx.exec('BEGIN IMMEDIATE');
        try {
          const result=await context.run(tx,()=>fn(...args));
          if(remote) await tx.commit();else tx.exec('COMMIT');
          return result;
        } catch(e) {
          if(remote) { if(!tx.closed) await tx.rollback(); }
          else if(tx.inTransaction) tx.exec('ROLLBACK');
          throw e;
        } finally {if(remote)tx.close();}
      })};
    },
  };
  adapters.set(source,db);
  return db;
}
module.exports={storage};
