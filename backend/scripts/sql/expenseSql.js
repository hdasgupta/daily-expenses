/**
 * @file backend/scripts/sql/expenseSql.js
 * @description Parameterized SQL query definitions for Expense Sql.
 * @exports expenseSql
 */

export const expenseSql = {
  countByDate: `SELECT COUNT(*),
      COALESCE(SUM(e.total_cost), 0) AS total_amount,
      (SELECT COALESCE(SUM(total_cost), 0) FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) expenses WHERE expense_date=$1 AND COALESCE(is_deleted, FALSE)=FALSE) AS date_total_amount
    FROM (SELECT * FROM public.expenses WHERE COALESCE(is_deleted, FALSE) = FALSE) e
    JOIN public.categories c ON c.id=e.category_id
    LEFT JOIN public.items i ON i.id=e.item_id
    LEFT JOIN public.marketing_locations ml ON ml.id=e.location_id
    WHERE e.expense_date=$1 AND COALESCE(e.is_deleted, FALSE)=FALSE
      AND (c.name ILIKE $2 OR COALESCE(i.name,'') ILIKE $2 OR COALESCE(e.other_item,'') ILIKE $2
           OR COALESCE(e.comment,'') ILIKE $2 OR COALESCE(ml.name,'') ILIKE $2)
      AND ($3::bigint IS NULL OR e.location_id=$3::bigint)
      AND ($4::bigint IS NULL OR e.category_id=$4::bigint)`,
  listByDate: (
    sort,
    dir,
  ) => `SELECT e.*, e.expense_date::text AS expense_date, c.name AS category, i.name AS item, u.name AS unit,
      ml.name AS location_name,
      cr.name AS created_by_role,
      COALESCE(json_agg(json_build_object(
        'survivorId',s.id,'survivorName',s.full_name,'shareType',es.share_type,'amount',es.amount
      ) ORDER BY s.full_name) FILTER (WHERE s.id IS NOT NULL),'[]') AS shares,
      COALESCE(
        (
          SELECT json_agg(
            json_build_object(
              'id', m.id,
              'itemName', m.item_name,
              'categoryName', mc.name,
              'quantity', m.quantity,
              'unitName', mu.name,
              'purchasedQuantity', m.purchased_quantity,
              'purchasedUnitName', mpu.name,
              'approximateCost', m.approximate_cost,
              'expensePrice', m.expense_price,
              'purchaseDate', m.purchase_date::text,
              'status', m.status,
              'locationName', ml2.name
            )
            ORDER BY m.id
          )
          FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
          LEFT JOIN public.categories mc ON mc.id = m.category_id
          LEFT JOIN public.units mu ON mu.id = m.unit_id
          LEFT JOIN public.units mpu ON mpu.id = m.purchased_unit_id
          LEFT JOIN public.marketing_locations ml2 ON ml2.id = m.location_id
          WHERE m.expense_id = e.id
        ),
        '[]'::json
      ) AS marketing_items
    FROM public.expenses e JOIN public.categories c ON c.id=e.category_id LEFT JOIN public.items i ON i.id=e.item_id
    LEFT JOIN public.units u ON u.id=e.unit_id
    LEFT JOIN public.marketing_locations ml ON ml.id=e.location_id
    LEFT JOIN public.users cu ON cu.id=e.created_by
    LEFT JOIN public.roles cr ON cr.id=cu.role_id
    LEFT JOIN public.expense_shares es ON es.expense_id=e.id
    LEFT JOIN public.survivors s ON s.id=es.survivor_id
    WHERE e.expense_date=$1 AND COALESCE(e.is_deleted, FALSE)=FALSE
      AND (c.name ILIKE $2 OR COALESCE(i.name,'') ILIKE $2 OR COALESCE(e.other_item,'') ILIKE $2
           OR COALESCE(e.comment,'') ILIKE $2 OR COALESCE(ml.name,'') ILIKE $2)
      AND ($3::bigint IS NULL OR e.location_id=$3::bigint)
      AND ($4::bigint IS NULL OR e.category_id=$4::bigint)
    GROUP BY e.id,c.name,i.name,u.name,ml.name,cr.name ORDER BY ${sort} ${dir} LIMIT $5 OFFSET $6`,
  find: `SELECT e.*, e.expense_date::text AS expense_date, c.name AS category, i.name AS item, u.name AS unit,
      ml.name AS location_name,
      cr.name AS created_by_role,
      COALESCE(json_agg(json_build_object(
        'survivorId',s.id,'survivorName',s.full_name,'shareType',es.share_type,'amount',es.amount
      ) ORDER BY s.full_name) FILTER (WHERE s.id IS NOT NULL),'[]') AS shares,
      COALESCE(
        (
          SELECT json_agg(
            json_build_object(
              'id', m.id,
              'itemName', m.item_name,
              'categoryName', mc.name,
              'quantity', m.quantity,
              'unitName', mu.name,
              'purchasedQuantity', m.purchased_quantity,
              'purchasedUnitName', mpu.name,
              'approximateCost', m.approximate_cost,
              'expensePrice', m.expense_price,
              'purchaseDate', m.purchase_date::text,
              'status', m.status,
              'locationName', ml2.name
            )
            ORDER BY m.id
          )
          FROM (SELECT * FROM public.marketing_list_items WHERE COALESCE(is_deleted, FALSE) = FALSE) m
          LEFT JOIN public.categories mc ON mc.id = m.category_id
          LEFT JOIN public.units mu ON mu.id = m.unit_id
          LEFT JOIN public.units mpu ON mpu.id = m.purchased_unit_id
          LEFT JOIN public.marketing_locations ml2 ON ml2.id = m.location_id
          WHERE m.expense_id = e.id
        ),
        '[]'::json
      ) AS marketing_items
    FROM public.expenses e JOIN public.categories c ON c.id=e.category_id LEFT JOIN public.items i ON i.id=e.item_id
    LEFT JOIN public.units u ON u.id=e.unit_id
    LEFT JOIN public.marketing_locations ml ON ml.id=e.location_id
    LEFT JOIN public.users cu ON cu.id=e.created_by
    LEFT JOIN public.roles cr ON cr.id=cu.role_id
    LEFT JOIN public.expense_shares es ON es.expense_id=e.id
    LEFT JOIN public.survivors s ON s.id=es.survivor_id WHERE e.id=$1 AND COALESCE(e.is_deleted, FALSE)=FALSE GROUP BY e.id,c.name,i.name,u.name,ml.name,cr.name`,
  create: `INSERT INTO public.expenses(expense_date,category_id,item_id,other_item,quantity,unit_id,total_cost,expense_type,comment,created_by,location_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
  update: `UPDATE public.expenses SET expense_date=$1,category_id=$2,item_id=$3,other_item=$4,quantity=$5,unit_id=$6,
    total_cost=$7,expense_type=$8,comment=$9,location_id=$10,updated_by=$11,updated_at=now() WHERE id=$12 AND COALESCE(is_deleted, FALSE)=FALSE RETURNING id`,
  deleteShares: "DELETE FROM public.expense_shares WHERE expense_id=$1",
  insertShare:
    "INSERT INTO public.expense_shares(expense_id,survivor_id,share_type,amount) VALUES($1,$2,$3,$4)",
  delete: "UPDATE public.expenses SET is_deleted=TRUE, deleted_by=$2, deleted_at=now(), updated_by=$2, updated_at=now() WHERE id=$1 AND COALESCE(is_deleted, FALSE)=FALSE",
  restore: "UPDATE public.expenses SET is_deleted=FALSE, deleted_by=NULL, deleted_at=NULL, updated_by=$2, updated_at=now() WHERE id=$1 AND COALESCE(is_deleted, FALSE)=TRUE RETURNING id",
  setProof: `UPDATE public.expenses SET proof_key=$1,updated_at=now() WHERE id=$2 RETURNING id,proof_key`,
  clearProof: "UPDATE public.expenses SET proof_key=NULL,updated_at=now() WHERE id=$1",
  setBulkSource: `UPDATE public.expenses SET proof_google_docs_id=$1,contract_download_url=$2,updated_at=now() WHERE id=$3`,
};
