export type CaptureInput={text:string;day:string;wallets:string[];categories:{name:string;kind:'in'|'out'}[]}
export type CaptureResult={flow:'in'|'out'|'unsupported';name:string;amount:number;date:string;walletIndex:number;categoryIndex:number}
