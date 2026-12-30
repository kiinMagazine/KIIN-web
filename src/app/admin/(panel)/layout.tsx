import AdminNav from '@/components/admin/AdminNav';
import Heartbeat from '@/components/admin/Heartbeat';
import {protectPage,unreadCount} from '@/lib/admin';
import {isDemo} from '@/lib/data';
export default async function PanelLayout({children}:{children:React.ReactNode}){await protectPage();const unread=await unreadCount();return <div className="admin-shell"><AdminNav unread={unread}/><main id="contenido" className="admin-main">{isDemo()?<p className="admin-banner">Supabase no está configurado: modo demo (solo lectura)</p>:<Heartbeat/>}{children}</main></div>;}
