// INR paise. Checkout and receipts must agree on the undiscounted fee.
function priceFor(product){
  return product==='all'?59900:9900;
}
module.exports={priceFor};
