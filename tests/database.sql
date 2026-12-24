-- Local synthetic data only. Invoke with backend/local-db.ps1 test.
BEGIN;
DO $test$
DECLARE
    a uuid := gen_random_uuid();
    b uuid := gen_random_uuid();
    v uuid := gen_random_uuid();
    actor uuid := gen_random_uuid();
    approver uuid := gen_random_uuid();
    rev_id uuid := gen_random_uuid();
    run uuid := gen_random_uuid();
    n integer;
BEGIN
    IF current_database() <> 'vendorcheck' OR current_user <> 'vendorcheck_app'
       OR inet_server_port() <> 55432 OR current_schema <> 'public' THEN
        RAISE EXCEPTION 'Wrong test target';
    END IF;

    PERFORM set_config('vendorcheck.tenant_id', a::text, true);
    PERFORM set_config('vendorcheck.trial_form','on',true);
    INSERT INTO "TrialRequests" ("Id","Company","Contact","Email","Phone","Source","Interest","Status","ConsentVersion","CreatedAt")
      SELECT gen_random_uuid(),'Sample','Test',gen_random_uuid()::text||'@example.invalid','+12025550101',
             'direct','Trial','New','2026-12-24',now()-age FROM (VALUES (interval '91 days'),(interval '89 days')) t(age);
    IF EXISTS(SELECT 1 FROM "TrialRequests") THEN RAISE EXCEPTION 'Contact information visible outside console'; END IF;
    UPDATE "TrialRequests" SET "Status"='Closed';
    IF FOUND THEN RAISE EXCEPTION 'Non-admin changed a lead'; END IF;
    DELETE FROM "TrialRequests";
    IF FOUND THEN RAISE EXCEPTION 'Non-admin deleted a lead'; END IF;
    PERFORM set_config('vendorcheck.trial_cleanup','on',true);
    IF EXISTS(SELECT FROM "TrialRequests" WHERE "CreatedAt">now()-interval '90 days') THEN RAISE EXCEPTION 'Retention scope too wide'; END IF;
    PERFORM set_config('vendorcheck.trial_cleanup','off',true);
    INSERT INTO "Tenants" VALUES (a, 'Test A');
    IF (SELECT count(*) FROM "PlanPrices") <> 8 THEN RAISE EXCEPTION 'Price catalogue missing'; END IF;
    UPDATE "PlanPrices" SET "Amount"=9;
    IF FOUND THEN RAISE EXCEPTION 'Non-admin changed prices'; END IF;
    INSERT INTO "SubscriptionOrders" ("Code","TenantId","BuyerId","TenantRevision","Plan","Months","Amount",
        "Bank","AccountNumber","Status","CreatedAt","ExpiresAt")
    VALUES ('VCK0000000000000001',a,actor,0,'Basic',1,1000,'Demo','0000','Pending',now(),now()+interval '30 min');
    BEGIN
        UPDATE "SubscriptionOrders" SET "Amount"=1;
        RAISE EXCEPTION 'Order amount modified';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM set_config('vendorcheck.tenant_id', b::text, true);
    IF EXISTS (SELECT FROM "SubscriptionOrders") THEN RAISE EXCEPTION 'Billing order leak'; END IF;
    PERFORM set_config('vendorcheck.tenant_id', a::text, true);
    PERFORM set_config('vendorcheck.auth_email', a::text || '@example.invalid', true);
    INSERT INTO "Users" ("UserId","TenantId","Email","PasswordHash","Role")
        VALUES (actor,a,a::text || '@example.invalid',gen_random_uuid()::text,'Owner');
    BEGIN
        UPDATE "Users" SET "WorkRole"='Manager',"Revision"="Revision"+1 WHERE "UserId"=actor;
        RAISE EXCEPTION 'User changed own role';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    IF (SELECT count(*) FROM "Users") <> 1 THEN RAISE EXCEPTION 'Account missing'; END IF;
    IF EXISTS (SELECT FROM "Users" WHERE "PayableReminders") THEN RAISE EXCEPTION 'Reminders enabled by default'; END IF;
    UPDATE "Users" SET "PayableReminders"=true WHERE "UserId"=actor;
    PERFORM set_config('vendorcheck.auth_email', b::text || '@example.invalid', true);
    IF EXISTS (SELECT FROM "Users") THEN RAISE EXCEPTION 'Account data leak'; END IF;
    IF EXISTS (SELECT FROM public.payable_reminder_recipients()) THEN RAISE EXCEPTION 'Recipient read outside dispatch'; END IF;
    PERFORM set_config('vendorcheck.reminder_scan','on',true);
    IF EXISTS (SELECT FROM "Users") THEN RAISE EXCEPTION 'Reminder worker can read user records'; END IF;
    IF (SELECT count(*) FROM public.payable_reminder_recipients() WHERE "UserId"=actor) <> 1
       THEN RAISE EXCEPTION 'Missing reminder recipient'; END IF;
    PERFORM set_config('vendorcheck.tenant_id', b::text, true);
    IF EXISTS (SELECT FROM public.payable_reminder_recipients() WHERE "UserId"=actor)
       THEN RAISE EXCEPTION 'Cross-tenant reminder leak'; END IF;
    PERFORM set_config('vendorcheck.tenant_id', a::text, true);
    PERFORM set_config('vendorcheck.reminder_scan','',true);
    INSERT INTO "Vendors" ("TenantId", "VendorId", "Code", "Name") VALUES (a, v, 'TEST', 'Demo A');
    INSERT INTO "ReconciliationRuns" ("TenantId","RunId","VendorId","Month","Matched","Changed","MissingFactory","MissingVendor","Duplicate","Paired","Higher","Lower")
    VALUES (a,run,v,'2026-12-01',0,1,0,0,1,1,50000,0) RETURNING "Version" INTO n;
    IF n <> 1 THEN RAISE EXCEPTION 'Expected first version'; END IF;
    INSERT INTO "ApprovalEvents" ("TenantId","RunId","Step","State","ActorId","ActorEmail","WorkRole")
        VALUES (a,run,0,'Pending',actor,a::text || '@example.invalid','Owner');
    IF (SELECT count(*) FROM "ApprovalEvents") <> 1 THEN RAISE EXCEPTION 'Missing approval'; END IF;
    BEGIN
        UPDATE "ApprovalEvents" SET "Note"='changed';
        RAISE EXCEPTION 'Approval changed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM "ApprovalEvents";
        RAISE EXCEPTION 'Approval erased';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    INSERT INTO "VendorPayables" ("TenantId","RunId","TotalAmount","PaidAmount","DueDate","ApprovedAt")
        VALUES (a,run,250000,0,'2026-12-25',clock_timestamp());
    IF (SELECT count(*) FROM "VendorPayables") <> 1 THEN RAISE EXCEPTION 'Missing payable'; END IF;
    BEGIN
        UPDATE "VendorPayables" SET "TotalAmount"=999;
        RAISE EXCEPTION 'Payable total modified';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM "VendorPayables";
        RAISE EXCEPTION 'Payable deleted';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    INSERT INTO "VendorPayments" ("TenantId","RunId","Sequence","Amount","PaidDate","Reference","ActorId","ActorEmail","WorkRole")
        VALUES (a,run,1,100000,'2026-12-16','PC-01',actor,a::text || '@example.invalid','Accountant');
    UPDATE "VendorPayables" SET "PaidAmount"=100000 WHERE "TenantId"=a AND "RunId"=run;
    BEGIN
        INSERT INTO "VendorPayments" ("TenantId","RunId","Sequence","Amount","PaidDate","Reference","ActorId","ActorEmail","WorkRole")
            VALUES (a,run,3,50000,'2026-12-16','PC-03',actor,a::text || '@example.invalid','Accountant');
        RAISE EXCEPTION 'Out-of-order payment accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO "VendorPayments" ("TenantId","RunId","Sequence","Amount","PaidDate","Reference","ActorId","ActorEmail","WorkRole")
            VALUES (a,run,2,150001,'2026-12-16','PC-OVER',actor,a::text || '@example.invalid','Accountant');
        RAISE EXCEPTION 'Overpayment accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        UPDATE "VendorPayments" SET "Amount"=1;
        RAISE EXCEPTION 'Payment modified';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        DELETE FROM "VendorPayments";
        RAISE EXCEPTION 'Payment deleted';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    INSERT INTO "VendorPayments" ("TenantId","RunId","Sequence","Amount","PaidDate","Reference","ActorId","ActorEmail","WorkRole")
        VALUES (a,run,2,150000,'2026-12-17','PC-02',actor,a::text || '@example.invalid','Owner');
    UPDATE "VendorPayables" SET "PaidAmount"=250000, "PaidAt"=clock_timestamp() WHERE "TenantId"=a AND "RunId"=run;
    BEGIN
        UPDATE "VendorPayables" SET "DueDate"='2027-01-01' WHERE "TenantId"=a AND "RunId"=run;
        RAISE EXCEPTION 'Settled payable modified';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        UPDATE "VendorPayables" SET "PaidAmount"=100000, "PaidAt"=NULL WHERE "TenantId"=a AND "RunId"=run;
        RAISE EXCEPTION 'PaidAmount lowered without reversal';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    INSERT INTO "VendorPaymentReversals" ("TenantId","ReversalId","RunId","TargetSequence","Amount","TargetReference","Status","Reason","RequestedById","RequestedByEmail","RequestedByRole")
        VALUES (a,rev_id,run,2,150000,'PC-02','Pending','Ghi nham so tien can dao',actor,a::text || '@example.invalid','Accountant');
    BEGIN
        INSERT INTO "VendorPaymentReversals" ("TenantId","ReversalId","RunId","TargetSequence","Amount","TargetReference","Reason","RequestedById","RequestedByEmail","RequestedByRole")
            VALUES (a,gen_random_uuid(),run,1,100000,'PC-01','Yeu cau thu hai',actor,'other@example.invalid','Accountant');
        RAISE EXCEPTION 'Two pending reversals accepted for the same payable';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        UPDATE "VendorPaymentReversals" SET "Reason"='Changed reason' WHERE "TenantId"=a AND "ReversalId"=rev_id;
        RAISE EXCEPTION 'Original reason modified';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO "VendorPayments" ("TenantId","RunId","Sequence","Kind","ReversesSequence","Amount","PaidDate","Reference","ActorId","ActorEmail","WorkRole")
            VALUES (a,run,3,'Reversal',2,-149999,'2026-12-17','PC-02',approver,'mgr@example.invalid','Manager');
        RAISE EXCEPTION 'Partial reversal accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO "VendorPayments" ("TenantId","RunId","Sequence","Kind","ReversesSequence","Amount","PaidDate","Reference","ActorId","ActorEmail","WorkRole")
            VALUES (a,run,3,'Reversal',2,-150000,'2026-12-17','PC-02',actor,a::text || '@example.invalid','Manager');
        RAISE EXCEPTION 'Original recorder reversed own payment';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO "VendorPayments" ("TenantId","RunId","Sequence","Kind","ReversesSequence","Amount","PaidDate","Reference","ActorId","ActorEmail","WorkRole")
        VALUES (a,run,3,'Reversal',2,-150000,'2026-12-17','PC-02',approver,'mgr@example.invalid','Manager');
    UPDATE "VendorPayables" SET "PaidAmount"=100000, "PaidAt"=NULL WHERE "TenantId"=a AND "RunId"=run;
    UPDATE "VendorPaymentReversals" SET "Status"='Approved',"ResolvedById"=approver,"ResolvedByEmail"='mgr@example.invalid',"ResolvedByRole"='Manager',"ReversalSequence"=3,"ResolvedAt"=clock_timestamp()
        WHERE "TenantId"=a AND "ReversalId"=rev_id;
    BEGIN
        UPDATE "VendorPaymentReversals" SET "Status"='Rejected',"DecisionNote"='thu sua lai' WHERE "TenantId"=a AND "ReversalId"=rev_id;
        RAISE EXCEPTION 'Resolved reversal modified';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        DELETE FROM "VendorPaymentReversals";
        RAISE EXCEPTION 'Reversal deleted';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    INSERT INTO "ReconciliationRows" ("TenantId","RunId","Source","RowNumber","WorkerCode","Hours","Ot","Amount") VALUES
        (a,run,'factory',2,'001',8,0,200000),
        (a,run,'vendor',2,'001',8,2,250000),
        (a,run,'vendor',3,'002',8,0,200000),
        (a,run,'vendor',4,'002',8,0,200000);
    IF (SELECT count(*) FROM "ReconciliationRows" WHERE "WorkerCode"='002') <> 2 THEN
        RAISE EXCEPTION 'Duplicate source row lost';
    END IF;
    BEGIN
        INSERT INTO "ReconciliationRows" VALUES (a,run,'factory',7,'003',8.123,0,NULL);
        RAISE EXCEPTION 'Invalid hours accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO "ReconciliationRuns" ("TenantId","RunId","VendorId","Month","Matched","Changed","MissingFactory","MissingVendor","Duplicate","Paired")
    VALUES (a,gen_random_uuid(),v,'2026-12-01',1,0,0,0,0,0) RETURNING "Version" INTO n;
    IF n <> 2 THEN RAISE EXCEPTION 'Expected second version'; END IF;
    INSERT INTO "ReconciliationRuns" ("TenantId","RunId","VendorId","Month","Matched","Changed","MissingFactory","MissingVendor","Duplicate","Paired")
    VALUES (a,gen_random_uuid(),v,'2027-01-01',1,0,0,0,0,0) RETURNING "Version" INTO n;
    IF n <> 1 THEN RAISE EXCEPTION 'Month must restart numbering'; END IF;
    IF (SELECT count(*) FROM "ReconciliationRuns") <> 3 THEN RAISE EXCEPTION 'Prior version lost'; END IF;
    BEGIN
        UPDATE "ReconciliationRuns" SET "Matched"=99 WHERE "RunId"=run;
        RAISE EXCEPTION 'History update allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;

    INSERT INTO "VendorContracts" ("TenantId","VendorId","ContractId","Code","StartMonth","EndMonth",
       "RegularRate","OtRate","HolidayRate","NightRate","IsArchived")
       VALUES (a,v,gen_random_uuid(),'H1','2026-01-01','2026-12-01',1,2,3,1,false);
    IF (SELECT count(*) FROM "VendorContracts") <> 1 THEN RAISE EXCEPTION 'Rate card missing'; END IF;
    BEGIN
        UPDATE "VendorContracts" SET "RegularRate"=999;
        RAISE EXCEPTION 'Rate overwrite allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO "ReconciliationRows" ("TenantId","RunId","Source","RowNumber","WorkerCode","Hours","Ot","Night")
            VALUES (a,run,'factory',8,'X',8,0,8.01);
        RAISE EXCEPTION 'Night hours larger than work hours accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    PERFORM set_config('vendorcheck.tenant_id', b::text, true);
    IF EXISTS (SELECT FROM "ApprovalEvents") THEN RAISE EXCEPTION 'Approval data leak'; END IF;
    IF EXISTS (SELECT FROM "VendorPayables") OR EXISTS (SELECT FROM "VendorPayments") OR EXISTS (SELECT FROM "VendorPaymentReversals") THEN
        RAISE EXCEPTION 'Payable data leak';
    END IF;
    IF EXISTS (SELECT FROM "VendorContracts") THEN RAISE EXCEPTION 'Rate card data leak'; END IF;
    IF EXISTS (SELECT FROM "Tenants") OR EXISTS (SELECT FROM "Vendors") OR EXISTS (SELECT FROM "ReconciliationRuns")
        OR EXISTS (SELECT FROM "ReconciliationRows") THEN RAISE EXCEPTION 'Tenant data leak'; END IF;
    INSERT INTO "Tenants" VALUES (b, 'Test B');
    BEGIN
        INSERT INTO "Users" ("UserId","TenantId","Email","PasswordHash","Role")
            VALUES (gen_random_uuid(),a,b::text || '@example.invalid',gen_random_uuid()::text,'Owner');
        RAISE EXCEPTION 'Wrong tenant for account';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO "Vendors" ("TenantId","VendorId","Code","Name") VALUES (a,gen_random_uuid(),'CROSS','Cross');
        RAISE EXCEPTION 'Cross-tenant write allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO "ReconciliationRows" VALUES (b,run,'vendor',5,'001',8,1,NULL);
        RAISE EXCEPTION 'Cross-tenant reference allowed';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    INSERT INTO "Vendors" ("TenantId","VendorId","Code","Name") VALUES (b,v,'TEST','Demo B');
    INSERT INTO "ReconciliationRuns" ("TenantId","RunId","VendorId","Month","Matched","Changed","MissingFactory","MissingVendor","Duplicate","Paired")
    VALUES (b,gen_random_uuid(),v,'2026-12-01',1,0,0,0,0,0) RETURNING "Version" INTO n;
    IF n <> 1 THEN RAISE EXCEPTION 'Tenant must restart numbering'; END IF;
    PERFORM set_config('vendorcheck.tenant_id','',true);
    IF EXISTS (SELECT FROM "ReconciliationRuns") THEN RAISE EXCEPTION 'Unscoped read'; END IF;
END;
$test$;
ROLLBACK;
