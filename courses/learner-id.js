const {createHash}=require('node:crypto');

// Stable ID for certificate matching. Never use this value for authentication.
function learnerId(id){
  const code=createHash('sha256').update('margdarshak:learner:'+id).digest('hex').slice(0,12).toUpperCase();
  return 'MG-'+code.match(/.{4}/g).join('-');
}
module.exports={learnerId};
