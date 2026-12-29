"""Marea 2027 de Colonia y Montevideo por análisis armónico (con corrección nodal) de la tabla SOHMA 2026."""
import numpy as np, datetime as dt
# (T,s,h,p) Doodson; grados/hora
rate=dict(T=15.0,s=0.5490165,h=0.0410686,p=0.0046418)
C={'Sa':(0,0,1,0),'Ssa':(0,0,2,0),'Mm':(0,1,0,-1),'Mf':(0,2,0,0),'Msf':(0,2,-2,0),
'Q1':(1,-3,1,1),'O1':(1,-2,1,0),'M1':(1,-1,1,0),'P1':(1,0,-1,0),'S1':(1,0,0,0),'K1':(1,0,1,0),'J1':(1,1,1,-1),'OO1':(1,2,1,0),
'2N2':(2,-4,2,2),'MU2':(2,-4,4,0),'N2':(2,-3,2,1),'NU2':(2,-3,4,-1),'M2':(2,-2,2,0),'L2':(2,-1,2,-1),'T2':(2,0,-1,0),'S2':(2,0,0,0),'K2':(2,0,2,0),
'MO3':(3,-4,3,0),'M3':(3,-3,3,0),'MK3':(3,-2,3,0),'MN4':(4,-5,4,1),'M4':(4,-4,4,0),'MS4':(4,-2,2,0),'S4':(4,0,0,0),'M6':(6,-6,6,0),'2MS6':(6,-4,4,0)}
def nod(n,N):
    c,s=np.cos,np.sin
    m2=(1-.037*c(N),-2.1*s(N)); o1=(1.009+.187*c(N),10.8*s(N)); k1=(1.006+.115*c(N),-8.9*s(N)); k2=(1.024+.286*c(N),-17.7*s(N))
    if n in('M2','N2','2N2','MU2','NU2','L2','MS4','2MS6'): return m2
    if n in('O1','Q1'): return o1
    if n=='K1': return k1
    if n=='K2': return k2
    if n in('M4','MN4'): return m2[0]**2,2*m2[1]
    if n=='M6': return m2[0]**3,3*m2[1]
    return 1+0*N,0*N
t0=dt.datetime(2026,1,1)
def base(h):
    t=(np.array(h)+3)/24; j=(t0-dt.datetime(2000,1,1,12)).days+ (0.5) + t  # dias desde J2000 (12h)
    j=(t0-dt.datetime(2000,1,1)).total_seconds()/86400-.5+t
    N=np.radians((125.04-0.0529538*j)%360)
    s=218.316+13.17639648*j;hh=280.466+.98564736*j;p=83.353+.11140353*j;T=15*(np.array(h)+3)
    A=[np.ones(len(h))]
    for n,(a,b,c,e) in C.items():
        f,u=nod(n,N);g=np.radians(a*T+b*s+c*hh+e*p+u);A+=[f*np.cos(g),f*np.sin(g)]
    return np.array(A).T
def calcular(serie):
    y=np.array([v for k in sorted(serie) if k[:4]=="2026" for v in serie[k]],float)
    assert len(y)==8760, "la serie 2026 tiene que estar completa"
    h=np.arange(8760); z=base(h+8760)@np.linalg.lstsq(base(h),y,rcond=None)[0]
    return {(dt.date(2027,1,1)+dt.timedelta(i)).isoformat():[int(round(v)) for v in z[i*24:i*24+24]] for i in range(365)}
