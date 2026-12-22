import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowUpRight, LayoutDashboard, Plus } from "lucide-react";
import "./globals.css";

export const metadata: Metadata = { title: "Prowider | Lead distribution", description: "Lead distribution and provider operations" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><header className="topbar"><Link href="/" className="brand"><span className="brand-mark">p.</span><span>prowider<span className="brand-dot">.</span><small>LEAD OPERATIONS</small></span></Link><nav><Link href="/request-service"><Plus size={15}/> Submit enquiry</Link><Link href="/dashboard"><LayoutDashboard size={15}/> Providers</Link><Link href="/test-tools"><Activity size={15}/> Test tools</Link></nav><a className="external-link" href="/dashboard">Live system <ArrowUpRight size={14}/></a></header>{children}<footer>PROWIDER OPERATIONS <span>Lead distribution · Provider network</span><span>System online</span></footer></body></html>;
}
