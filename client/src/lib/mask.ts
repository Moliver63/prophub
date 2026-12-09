const d = (v: string) => v.replace(/\D/g, "");
export const maskPhone = (v: string) => { const n = d(v).slice(0, 11); if (n.length <= 2) return n; if (n.length <= 6) return `(${n.slice(0, 2)}) ${n.slice(2)}`; if (n.length <= 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`; return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`; };
export const maskCpf = (v: string) => { const n = d(v).slice(0, 11); return n.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d{1,2})$/, "$1-$2"); };
export const maskCnpj = (v: string) => { const n = d(v).slice(0, 14); return n.replace(/(\d{2})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})(\d)/, "$1/$2").replace(/(\d{4})(\d{1,2})$/, "$1-$2"); };
/** CPF até 11 dígitos, CNPJ acima disso. */
export const maskDoc = (v: string) => (d(v).length > 11 ? maskCnpj(v) : maskCpf(v));
/** Dinheiro em reais: dígitos viram centavos, exibe 1.234,56. */
export const maskMoney = (v: string) => { const n = d(v).replace(/^0+/, ""); if (!n) return ""; const p = n.padStart(3, "0"); return `${p.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${p.slice(-2)}`; };
