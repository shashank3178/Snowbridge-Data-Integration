import type { Metadata } from "next";
import "./globals.css";
export const metadata:Metadata={title:"Snowbridge — Data Integration",description:"A secure control plane for your data pipelines."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}