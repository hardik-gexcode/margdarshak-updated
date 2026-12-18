import {Mail} from 'lucide-react';
import './site-footer.css';

export const supportEmail='support@marg-darshak.com';
export const paymentEmail='mailto:'+supportEmail+'?subject=Margdarshak%20payment%20issue';

export default function SiteFooter(){
  return <footer className="site-footer">
    <div className="site-footer-body">
      <div className="site-footer-links">
        <a href="/about">About Margdarshak</a>
        <a href="/contact">Contact us</a>
        <a href="/refunds">Payments &amp; refunds</a>
        <a href="/privacy">Privacy Policy</a>
        <a href="/terms">Terms of Use</a>
        <a className="site-support" href={'mailto:'+supportEmail}><Mail size={16} aria-hidden="true"/>{supportEmail}</a>
      </div>
      <div className="site-footer-rights">
        <span>© 2026 Margdarshak Technologies Pvt Ltd. All rights reserved.</span>
        <span>Margdarshak™ · <a href="/terms#jurisdiction">Rajasthan jurisdiction, subject to applicable law</a></span>
      </div>
    </div>
  </footer>;
}
